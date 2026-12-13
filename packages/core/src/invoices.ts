import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, desc, eq, inArray, lt, lte, ne, type SQL, sql } from 'drizzle-orm'
import { planIncludes } from './billing'
import { ensureCashSetup, usableAccount } from './cash'
import { defaultCashCategories } from './cashbook'
import { DomainError } from './errors'
import { assertFileKind, fileSummary } from './files'
import { signedBasts } from './handovers'
import {
  type AgingBucket,
  agingBucket,
  agingBuckets,
  daysOverdue,
  displayInvoiceStatus,
  formatLongDate,
  type InvoiceStatus,
  invoiceReminderText,
  needsEMeterai,
  outstanding,
  retentionAmount,
  terbilang,
  type WithholdingKind,
  waPhone,
  withholdingRateCode,
} from './invoicing'
import {
  calculateTotals,
  formatDecimalInput,
  formatRupiah,
  lineAmount,
  splitByPercent,
} from './money'
import { notify } from './notifications'
import { addDays, quoteNumber, todayIn } from './numbering'
import { loadCustomerSnapshot } from './quotes'
import type {
  InvoiceData,
  InvoiceListQuery,
  InvoicePaymentData,
  InvoiceStatusChange,
  TaxInvoiceData,
} from './schemas'
import { allocateNumber, getTenantSettings } from './settings'

const {
  basts,
  cashCategories,
  cashAccounts,
  cashTransactions,
  invoiceItems,
  invoicePayments,
  invoices,
  notifications,
  organization,
  projectTerms,
  projects,
  quoteItems,
  quotes,
  taxRates,
} = schema

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })
const sum = (values: string[]) => values.reduce((a, v) => a.plus(v), new D(0)).toFixed(2)

type Actor = { userId: string }
type InvoiceRow = typeof invoices.$inferSelect

// ── Tax rates (dated config) ──

/** The rate for a `tax_rates` code in force on `date`, or null when there is none. */
export async function taxRateOn(tx: Tx, code: string, date: string) {
  const [row] = await tx
    .select({ rate: taxRates.rate, basis: taxRates.basis, effectiveFrom: taxRates.effectiveFrom })
    .from(taxRates)
    .where(and(eq(taxRates.code, code), lte(taxRates.effectiveFrom, date)))
    .orderBy(desc(taxRates.effectiveFrom))
    .limit(1)
  return row ?? null
}

async function ppnRateOn(tx: Tx, date: string) {
  const row = await taxRateOn(tx, 'ppn', date)
  if (!row) throw new DomainError('invalid_input', 'Tarif PPN untuk tanggal ini belum tersedia')
  return row.rate
}

// ── Lookups ──

async function lockInvoice(tx: Tx, id: string) {
  const [row] = await tx.select().from(invoices).where(eq(invoices.id, id)).for('update')
  if (!row) throw new DomainError('not_found', 'Invoice tidak ditemukan')
  return row
}

async function loadProject(tx: Tx, id: string) {
  const [project] = await tx.select().from(projects).where(eq(projects.id, id))
  if (!project) throw new DomainError('invalid_input', 'Proyek tidak ditemukan')
  return project
}

async function loadTerm(tx: Tx, termId: string) {
  const [row] = await tx
    .select({ term: projectTerms, project: projects })
    .from(projectTerms)
    .innerJoin(projects, eq(projects.id, projectTerms.projectId))
    .where(eq(projectTerms.id, termId))
  if (!row) throw new DomainError('invalid_input', 'Termin tidak ditemukan')
  return row
}

/** A termin can have one live invoice. */
async function assertTermFree(tx: Tx, termId: string, exceptInvoiceId?: string) {
  const [taken] = await tx
    .select({ number: invoices.number })
    .from(invoices)
    .where(
      and(
        eq(invoices.termId, termId),
        ne(invoices.status, 'cancelled'),
        exceptInvoiceId ? ne(invoices.id, exceptInvoiceId) : undefined,
      ),
    )
  if (taken) {
    throw new DomainError('invalid_state', `Termin ini sudah ditagih di invoice ${taken.number}`)
  }
}

/** An accepted quote that wasn't made into a project and has no live invoice. */
async function invoiceableQuote(tx: Tx, quoteId: string, exceptInvoiceId?: string) {
  const [quote] = await tx.select().from(quotes).where(eq(quotes.id, quoteId))
  if (!quote) throw new DomainError('invalid_input', 'Penawaran tidak ditemukan')
  if (quote.status !== 'accepted') {
    throw new DomainError('invalid_state', 'Hanya penawaran yang sudah disetujui yang bisa ditagih')
  }
  const [project] = await tx
    .select({ number: projects.number })
    .from(projects)
    .where(eq(projects.quoteId, quoteId))
  if (project) {
    throw new DomainError(
      'invalid_state',
      `Penawaran ini sudah jadi proyek ${project.number}. Tagih lewat termin proyeknya.`,
    )
  }
  const [taken] = await tx
    .select({ number: invoices.number })
    .from(invoices)
    .where(
      and(
        eq(invoices.quoteId, quoteId),
        ne(invoices.status, 'cancelled'),
        exceptInvoiceId ? ne(invoices.id, exceptInvoiceId) : undefined,
      ),
    )
  if (taken) {
    throw new DomainError('invalid_state', `Penawaran ini sudah ditagih di invoice ${taken.number}`)
  }
  return quote
}

/**
 * Retention of a project: held back on its invoices, already billed on
 * retention invoices, and what is left to bill.
 */
/** A signed BAST of the invoice's project, or null when none is attached. */
async function attachableBast(tx: Tx, bastId: string | null, projectId: string | null) {
  if (!bastId) return null
  if (!projectId) {
    throw new DomainError('invalid_input', 'Pilih proyek dulu untuk melampirkan BAST')
  }
  const [bast] = await tx
    .select({ projectId: basts.projectId, status: basts.status })
    .from(basts)
    .where(eq(basts.id, bastId))
  if (!bast) throw new DomainError('invalid_input', 'BAST tidak ditemukan')
  if (bast.projectId !== projectId) {
    throw new DomainError('invalid_input', 'BAST itu dari proyek lain')
  }
  if (bast.status !== 'signed') {
    throw new DomainError('invalid_input', 'Lampirkan BAST yang sudah ditandatangani')
  }
  return bastId
}

export async function retentionSummary(
  tx: Tx,
  projectId: string,
  exceptInvoiceId?: string,
  { withoutHeldBy }: { withoutHeldBy?: string } = {},
) {
  const live = and(eq(invoices.projectId, projectId), ne(invoices.status, 'cancelled'))
  // Only invoices that went out hold anything back: a draft can still change or be deleted.
  const holds = sql`${invoices.kind} <> 'retention' and ${invoices.status} in ('sent', 'partial', 'paid')${
    withoutHeldBy ? sql` and ${invoices.id} <> ${withoutHeldBy}` : sql``
  }`
  const [row] = await tx
    .select({
      held: sql<string>`coalesce(sum(${invoices.retention}) filter (where ${holds}), 0)::numeric(15,2)::text`,
      billed: sql<string>`coalesce(sum(${invoices.subtotal}) filter (where ${invoices.kind} = 'retention'${
        exceptInvoiceId ? sql` and ${invoices.id} <> ${exceptInvoiceId}` : sql``
      }), 0)::numeric(15,2)::text`,
    })
    .from(invoices)
    .where(live)
  const held = row?.held ?? '0.00'
  const billed = row?.billed ?? '0.00'
  return { held, billed, outstanding: new D(held).minus(billed).toFixed(2) }
}

// ── Defaults for the new invoice form ──

const percentText = (value: string) => formatDecimalInput(value)

/** Form values show numbers the way people type them: "3.500.000", "2,5". */
const asInput = (value: string) => formatDecimalInput(value)

export async function invoiceDefaults(
  tx: Tx,
  { term, quote, retention }: { term?: string; quote?: string; retention?: string } = {},
) {
  const settings = await getTenantSettings(tx)
  const issueDate = todayIn()
  const common = {
    issueDate,
    dueDate: addDays(issueDate, settings.invoiceDueDays),
    attention: '',
    notes: '',
    projectId: null as string | null,
    termId: null as string | null,
    quoteId: null as string | null,
    bastId: null as string | null,
    retentionPercent: '0',
  }
  const ppnRate = await ppnRateOn(tx, issueDate)

  if (term) {
    await assertTermFree(tx, term)
    const { term: t, project } = await loadTerm(tx, term)
    const terms = await tx
      .select({ id: projectTerms.id, percent: projectTerms.percent })
      .from(projectTerms)
      .where(eq(projectTerms.projectId, project.id))
      .orderBy(asc(projectTerms.position))
    const shares = splitByPercent(
      project.contractValue,
      terms.map((x) => x.percent),
    )
    const share = shares[terms.findIndex((x) => x.id === t.id)] ?? '0.00'
    const projectBasts = await signedBasts(tx, [project.id])
    return {
      ppnRate,
      context: {
        project: { id: project.id, number: project.number, name: project.name },
        term: { label: t.label, percent: t.percent, requiresBast: t.requiresBast },
        quote: null,
        retention: null,
      },
      values: {
        ...common,
        // The latest signed BAST, when the termin needs one.
        bastId: t.requiresBast ? (projectBasts[0]?.id ?? null) : null,
        kind: 'term' as const,
        customerId: project.customerId,
        projectId: project.id,
        termId: t.id,
        subject: `${project.name} · ${t.label}`,
        notes: t.note ?? '',
        taxMode: project.taxMode,
        retentionPercent: asInput(project.retentionPercent),
        items: [
          {
            description: `${t.label} ${percentText(t.percent)}%`,
            details: [project.name, project.poNumber ? `PO ${project.poNumber}` : null]
              .filter(Boolean)
              .join(' · '),
            qty: '1',
            unit: 'ls',
            unitPrice: asInput(share),
            discount: '0',
          },
        ],
      },
    }
  }

  if (quote) {
    const q = await invoiceableQuote(tx, quote)
    const items = await tx
      .select()
      .from(quoteItems)
      .where(eq(quoteItems.quoteId, q.id))
      .orderBy(asc(quoteItems.position))
    return {
      ppnRate,
      context: {
        project: null,
        term: null,
        quote: { id: q.id, number: quoteNumber(q.baseNumber, q.revision) },
        retention: null,
      },
      values: {
        ...common,
        kind: 'regular' as const,
        customerId: q.customerId,
        quoteId: q.id,
        attention: q.attention ?? '',
        subject: q.subject,
        taxMode: q.taxMode,
        items: items.map((i) => ({
          description: i.description,
          details: i.details ?? '',
          qty: asInput(i.qty),
          unit: i.unit,
          unitPrice: asInput(i.unitPrice),
          discount: asInput(i.discount),
        })),
      },
    }
  }

  if (retention) {
    const project = await loadProject(tx, retention)
    const summary = await retentionSummary(tx, project.id)
    if (!new D(summary.outstanding).gt(0)) {
      throw new DomainError('invalid_state', 'Tidak ada retensi yang belum ditagih di proyek ini')
    }
    return {
      ppnRate,
      context: {
        project: { id: project.id, number: project.number, name: project.name },
        term: null,
        quote: null,
        retention: summary,
      },
      values: {
        ...common,
        kind: 'retention' as const,
        customerId: project.customerId,
        projectId: project.id,
        subject: `${project.name} · Retensi`,
        notes: 'PPN atas retensi sudah ditagih di invoice termin.',
        taxMode: 'none' as const,
        items: [
          {
            description: `Retensi ${percentText(project.retentionPercent)}%`,
            details: project.name,
            qty: '1',
            unit: 'ls',
            unitPrice: asInput(summary.outstanding),
            discount: '0',
          },
        ],
      },
    }
  }

  return {
    ppnRate,
    context: { project: null, term: null, quote: null, retention: null },
    values: {
      ...common,
      kind: 'regular' as const,
      customerId: '',
      subject: '',
      taxMode: settings.taxMode,
      items: [
        { description: '', details: '', qty: '1', unit: 'unit', unitPrice: '', discount: '0' },
      ],
    },
  }
}

// ── Create / update ──

/**
 * Where an invoice's customer, project, tax and retention come from: a
 * termin takes them from its project, a retention invoice has no PPN and no
 * retention of its own, a quote fixes the customer.
 */
async function resolveSource(tx: Tx, data: InvoiceData, current?: InvoiceRow) {
  const kind = current?.kind ?? data.kind
  if (kind === 'term') {
    const termId = current ? current.termId : data.termId
    if (!termId) throw new DomainError('invalid_input', 'Termin dari invoice ini sudah dihapus')
    await assertTermFree(tx, termId, current?.id)
    const { term, project } = await loadTerm(tx, termId)
    const bastId = await attachableBast(tx, data.bastId, project.id)
    // Without the BAST module in the plan, a term can't wait for a BAST.
    if (term.requiresBast && !bastId && (await planIncludes(tx, 'handovers'))) {
      throw new DomainError(
        'invalid_input',
        `Termin "${term.label}" perlu BAST yang sudah ditandatangani. Lampirkan BAST-nya.`,
      )
    }
    return {
      kind,
      customerId: project.customerId,
      projectId: project.id,
      termId,
      quoteId: null,
      bastId,
      taxMode: data.taxMode,
      retentionPercent: data.retentionPercent,
    }
  }
  if (kind === 'retention') {
    const projectId = current?.projectId ?? data.projectId
    if (!projectId) throw new DomainError('invalid_input', 'Pilih proyek')
    const project = await loadProject(tx, projectId)
    return {
      kind,
      customerId: project.customerId,
      projectId,
      termId: null,
      quoteId: null,
      bastId: await attachableBast(tx, data.bastId, projectId),
      taxMode: 'none' as const,
      retentionPercent: '0',
    }
  }
  const quoteId = current ? current.quoteId : data.quoteId
  const quote = quoteId ? await invoiceableQuote(tx, quoteId, current?.id) : null
  const customerId = quote?.customerId ?? data.customerId
  if (data.projectId) {
    const project = await loadProject(tx, data.projectId)
    if (project.customerId !== customerId) {
      throw new DomainError('invalid_input', 'Proyek itu milik pelanggan lain')
    }
  }
  return {
    kind,
    customerId,
    projectId: data.projectId,
    termId: null,
    quoteId,
    bastId: await attachableBast(tx, data.bastId, data.projectId),
    taxMode: data.taxMode,
    retentionPercent: data.retentionPercent,
  }
}

async function invoiceColumns(tx: Tx, data: InvoiceData, current?: InvoiceRow) {
  const source = await resolveSource(tx, data, current)
  const taxRate = await ppnRateOn(tx, data.issueDate)
  const totals = calculateTotals(data.items, { mode: source.taxMode, rate: taxRate })
  const retention = retentionAmount(totals.subtotal, source.retentionPercent)
  const amountDue = new D(totals.total).minus(retention).toFixed(2)
  if (current && new D(current.paidAmount).gt(amountDue)) {
    throw new DomainError('invalid_input', 'Total tagihan tidak boleh di bawah yang sudah dibayar')
  }
  if (source.kind === 'retention' && source.projectId) {
    const summary = await retentionSummary(tx, source.projectId, current?.id)
    if (new D(totals.total).gt(summary.outstanding)) {
      throw new DomainError(
        'invalid_input',
        `Retensi yang belum ditagih tinggal ${formatRupiah(summary.outstanding)}`,
      )
    }
  }
  return {
    ...source,
    customerSnapshot: await loadCustomerSnapshot(tx, source.customerId),
    attention: data.attention ?? null,
    subject: data.subject,
    issueDate: data.issueDate,
    dueDate: data.dueDate,
    notes: data.notes ?? null,
    taxRate,
    subtotal: totals.subtotal,
    discount: totals.discount,
    taxBase: totals.taxBase,
    tax: totals.tax,
    total: totals.total,
    retention,
    amountDue,
  }
}

async function insertItems(tx: Tx, invoiceId: string, items: InvoiceData['items']) {
  await tx.insert(invoiceItems).values(
    items.map((item, index) => ({
      ...item,
      invoiceId,
      position: index + 1,
      amount: lineAmount(item),
    })),
  )
}

export async function createInvoice(tx: Tx, data: InvoiceData, actor: Actor) {
  const columns = await invoiceColumns(tx, data)
  const settings = await getTenantSettings(tx)
  const number = await allocateNumber(tx, {
    docType: 'invoice',
    format: settings.invoiceNumberFormat,
    reset: settings.invoiceNumberReset,
    code: settings.documentCode,
    date: data.issueDate,
    label: 'invoice',
    isTaken: async (candidate) => {
      const [taken] = await tx
        .select({ id: invoices.id })
        .from(invoices)
        .where(eq(invoices.number, candidate))
        .limit(1)
      return Boolean(taken)
    },
  })
  const [row] = await tx
    .insert(invoices)
    .values({ ...columns, number, createdBy: actor.userId })
    .returning({ id: invoices.id })
  if (!row) throw new Error('createInvoice: insert returned no row')
  await insertItems(tx, row.id, data.items)
  return getInvoice(tx, row.id)
}

/** A draft, or a sent invoice nobody has paid yet, can still be changed. */
export async function updateInvoice(tx: Tx, id: string, data: InvoiceData) {
  const current = await lockInvoice(tx, id)
  if (current.status === 'cancelled') {
    throw new DomainError('invalid_state', 'Invoice yang dibatalkan tidak bisa diubah')
  }
  if (new D(current.paidAmount).gt(0)) {
    throw new DomainError(
      'invalid_state',
      'Invoice yang sudah dibayar tidak bisa diubah. Hapus pembayarannya dulu.',
    )
  }
  const columns = await invoiceColumns(tx, data, current)
  assertFakturUnchanged(current, columns)
  await tx.update(invoices).set(columns).where(eq(invoices.id, id))
  if (current.kind !== 'retention' && current.projectId) {
    const after = await retentionSummary(tx, current.projectId)
    if (new D(after.outstanding).lt(0)) {
      throw new DomainError(
        'invalid_input',
        `Retensi proyek ini sudah ditagih ${formatRupiah(after.billed)} di invoice retensi. Batalkan invoice retensinya dulu.`,
      )
    }
  }
  await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, id))
  await insertItems(tx, id, data.items)
  return getInvoice(tx, id)
}

/**
 * Once its faktur pajak went to Coretax (exported or given an NSFP), an invoice's buyer and
 * amounts are on that faktur: changing them here would leave the two disagreeing.
 */
function assertFakturUnchanged(
  current: InvoiceRow,
  next: Pick<
    InvoiceRow,
    'customerId' | 'taxMode' | 'subtotal' | 'discount' | 'taxBase' | 'tax' | 'total'
  >,
) {
  if (!current.taxInvoiceNumber && !current.taxExportedAt) return
  const amounts = ['subtotal', 'discount', 'taxBase', 'tax', 'total'] as const
  const changed =
    current.customerId !== next.customerId ||
    current.taxMode !== next.taxMode ||
    amounts.some((key) => !new D(current[key]).eq(next[key]))
  if (changed) {
    throw new DomainError(
      'invalid_state',
      current.taxInvoiceNumber
        ? `Faktur pajak ${current.taxInvoiceNumber} sudah terbit untuk invoice ini, jadi pelanggan dan nilainya tidak bisa diubah. Batalkan atau buat faktur pengganti di Coretax dulu, lalu kosongkan NSFP-nya di sini.`
        : 'Invoice ini sudah diekspor ke Coretax, jadi pelanggan dan nilainya tidak bisa diubah. Kalau fakturnya sudah dibatalkan atau tidak jadi diunggah, simpan NSFP kosong di invoice ini untuk melepas tanda ekspornya.',
    )
  }
}

export async function setInvoiceStatus(tx: Tx, id: string, change: InvoiceStatusChange) {
  const invoice = await lockInvoice(tx, id)
  if (change.action === 'send') {
    if (invoice.status !== 'draft') {
      throw new DomainError('invalid_state', 'Invoice ini sudah terkirim')
    }
    await tx.update(invoices).set({ status: 'sent', sentAt: new Date() }).where(eq(invoices.id, id))
  } else {
    if (invoice.status === 'cancelled') {
      throw new DomainError('invalid_state', 'Invoice ini sudah dibatalkan')
    }
    if (new D(invoice.paidAmount).gt(0)) {
      throw new DomainError(
        'invalid_state',
        'Invoice yang sudah dibayar tidak bisa dibatalkan. Hapus pembayarannya dulu.',
      )
    }
    await assertRetentionStillHeld(tx, invoice)
    await tx
      .update(invoices)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: change.reason ?? null })
      .where(eq(invoices.id, id))
  }
  return getInvoice(tx, id)
}

/**
 * A termin invoice can't go away while a retention invoice bills what it held back:
 * the project would then have billed more retention than it held.
 */
async function assertRetentionStillHeld(tx: Tx, invoice: InvoiceRow) {
  if (invoice.kind === 'retention' || !invoice.projectId || !new D(invoice.retention).gt(0)) return
  const after = await retentionSummary(tx, invoice.projectId, undefined, {
    withoutHeldBy: invoice.id,
  })
  if (new D(after.outstanding).lt(0)) {
    throw new DomainError(
      'invalid_state',
      `Retensi dari invoice ini sudah ditagih di invoice retensi (${formatRupiah(after.billed)}). Batalkan invoice retensinya dulu.`,
    )
  }
}

/** Only a draft is deleted outright; a sent invoice is cancelled so its number stays accounted for. */
export async function deleteInvoice(tx: Tx, id: string) {
  const invoice = await lockInvoice(tx, id)
  if (invoice.status !== 'draft') {
    throw new DomainError(
      'invalid_state',
      'Hanya draft yang bisa dihapus. Invoice yang sudah terkirim dibatalkan saja.',
    )
  }
  await tx.delete(invoices).where(eq(invoices.id, id))
}

export async function setTaxInvoice(tx: Tx, id: string, data: TaxInvoiceData) {
  const invoice = await lockInvoice(tx, id)
  if (invoice.taxMode === 'none') {
    throw new DomainError('invalid_state', 'Invoice ini tanpa PPN, jadi tidak ada faktur pajak')
  }
  await tx
    .update(invoices)
    .set({
      taxInvoiceNumber: data.taxInvoiceNumber ?? null,
      taxInvoiceDate: data.taxInvoiceNumber ? (data.taxInvoiceDate ?? invoice.issueDate) : null,
      // No faktur any more (cancelled in Coretax, or never uploaded): export it afresh.
      ...(data.taxInvoiceNumber ? {} : { taxExportedAt: null }),
    })
    .where(eq(invoices.id, id))
  return getInvoice(tx, id)
}

// ── Payments ──

const customerPaymentCategoryName = defaultCashCategories.in[0]?.name ?? 'Pembayaran pelanggan'

/** The cash-in category invoice payments are booked under, made when missing. */
async function customerPaymentCategory(tx: Tx) {
  await ensureCashSetup(tx)
  const rows = await tx
    .select({ id: cashCategories.id, name: cashCategories.name, archived: cashCategories.archived })
    .from(cashCategories)
    .where(eq(cashCategories.direction, 'in'))
    .orderBy(asc(cashCategories.position))
  const named = rows.find((r) => r.name.toLowerCase() === customerPaymentCategoryName.toLowerCase())
  const pick = named ?? rows.find((r) => !r.archived)
  if (pick) return pick.id
  const [created] = await tx
    .insert(cashCategories)
    .values({ direction: 'in', name: customerPaymentCategoryName, position: 0 })
    .returning({ id: cashCategories.id })
  if (!created) throw new Error('customerPaymentCategory: insert returned no row')
  return created.id
}

/**
 * Records a payment: the money received goes into the cash book as cash in,
 * a kwitansi number is drawn, and the invoice becomes Sebagian or Lunas.
 */
export async function recordInvoicePayment(
  tx: Tx,
  id: string,
  data: InvoicePaymentData,
  actor: Actor,
) {
  const invoice = await lockInvoice(tx, id)
  if (invoice.status === 'cancelled') {
    throw new DomainError('invalid_state', 'Invoice ini sudah dibatalkan')
  }
  if (invoice.status === 'paid') throw new DomainError('invalid_state', 'Invoice ini sudah lunas')
  const settled = new D(data.amount).plus(data.withholdingAmount)
  const balance = outstanding(invoice)
  if (settled.gt(balance)) {
    throw new DomainError(
      'invalid_input',
      `Pembayaran ${formatRupiah(settled.toFixed(2))} melebihi sisa tagihan ${formatRupiah(balance)}`,
    )
  }
  await usableAccount(tx, data.accountId)
  await assertFileKind(tx, data.withholdingSlipFileId, 'withholding_slip')

  const [cash] = await tx
    .insert(cashTransactions)
    .values({
      accountId: data.accountId,
      date: data.date,
      direction: 'in',
      amount: data.amount,
      description: `Pembayaran ${invoice.number} · ${invoice.customerSnapshot.name}`,
      categoryId: await customerPaymentCategory(tx),
      projectId: invoice.projectId,
      source: 'invoice_payment',
      createdBy: actor.userId,
    })
    .returning({ id: cashTransactions.id })
  if (!cash) throw new Error('recordInvoicePayment: cash insert returned no row')

  const settings = await getTenantSettings(tx)
  const receiptNumber = await allocateNumber(tx, {
    docType: 'receipt',
    format: settings.receiptNumberFormat,
    reset: settings.receiptNumberReset,
    code: settings.documentCode,
    date: data.date,
    label: 'kwitansi',
    isTaken: async (candidate) => {
      const [taken] = await tx
        .select({ id: invoicePayments.id })
        .from(invoicePayments)
        .where(eq(invoicePayments.receiptNumber, candidate))
        .limit(1)
      return Boolean(taken)
    },
  })
  await tx.insert(invoicePayments).values({
    invoiceId: id,
    receiptNumber,
    date: data.date,
    amount: data.amount,
    withholdingKind: data.withholdingKind,
    withholdingRate: data.withholdingRate,
    withholdingBase: data.withholdingBase,
    withholdingAmount: data.withholdingAmount,
    withholdingSlipFileId: data.withholdingSlipFileId,
    accountId: data.accountId,
    cashTransactionId: cash.id,
    reference: data.reference ?? null,
    notes: data.notes ?? null,
    createdBy: actor.userId,
  })

  const paidAmount = new D(invoice.paidAmount).plus(settled)
  const paid = paidAmount.gte(invoice.amountDue)
  await tx
    .update(invoices)
    .set({
      paidAmount: paidAmount.toFixed(2),
      status: paid ? 'paid' : 'partial',
      paidAt: paid ? data.date : null,
      sentAt: invoice.sentAt ?? new Date(),
    })
    .where(eq(invoices.id, id))
  return getInvoice(tx, id)
}

/** Removes a payment and its cash-in entry; the invoice goes back to Terkirim or Sebagian. */
export async function deleteInvoicePayment(tx: Tx, invoiceId: string, paymentId: string) {
  const invoice = await lockInvoice(tx, invoiceId)
  const [payment] = await tx
    .select()
    .from(invoicePayments)
    .where(and(eq(invoicePayments.id, paymentId), eq(invoicePayments.invoiceId, invoiceId)))
  if (!payment) throw new DomainError('not_found', 'Pembayaran tidak ditemukan')
  await tx.delete(invoicePayments).where(eq(invoicePayments.id, paymentId))
  await tx.delete(cashTransactions).where(eq(cashTransactions.id, payment.cashTransactionId))
  const paidAmount = new D(invoice.paidAmount)
    .minus(payment.amount)
    .minus(payment.withholdingAmount)
  await tx
    .update(invoices)
    .set({
      paidAmount: paidAmount.toFixed(2),
      status: paidAmount.gt(0) ? 'partial' : 'sent',
      paidAt: null,
    })
    .where(eq(invoices.id, invoiceId))
  return getInvoice(tx, invoiceId)
}

/** What the payment form needs: accounts to receive into and suggested withholding rates. */
export async function paymentDefaults(tx: Tx, id: string) {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id))
  if (!invoice) throw new DomainError('not_found', 'Invoice tidak ditemukan')
  await ensureCashSetup(tx)
  const settings = await getTenantSettings(tx)
  const accounts = await tx
    .select({ id: cashAccounts.id, name: cashAccounts.name, kind: cashAccounts.kind })
    .from(cashAccounts)
    .where(eq(cashAccounts.archived, false))
    .orderBy(asc(cashAccounts.position), asc(cashAccounts.name))
  const today = todayIn()
  const rates: Record<WithholdingKind, { rate: string; basis: string } | null> = {
    none: null,
    pph23: null,
    pph4_2: null,
  }
  for (const kind of ['pph23', 'pph4_2'] as const) {
    const code = withholdingRateCode(kind, settings.constructionQualification)
    const row = code ? await taxRateOn(tx, code, today) : null
    rates[kind] = row ? { rate: row.rate, basis: row.basis } : null
  }
  return {
    today,
    accounts,
    rates,
    constructionQualification: settings.constructionQualification,
    balance: outstanding(invoice),
    subtotal: invoice.subtotal,
    total: invoice.total,
  }
}

// ── Read ──

export async function getInvoice(tx: Tx, id: string) {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id))
  if (!invoice) throw new DomainError('not_found', 'Invoice tidak ditemukan')
  const today = todayIn()

  const items = await tx
    .select({
      position: invoiceItems.position,
      description: invoiceItems.description,
      details: invoiceItems.details,
      qty: invoiceItems.qty,
      unit: invoiceItems.unit,
      unitPrice: invoiceItems.unitPrice,
      discount: invoiceItems.discount,
      amount: invoiceItems.amount,
    })
    .from(invoiceItems)
    .where(eq(invoiceItems.invoiceId, id))
    .orderBy(asc(invoiceItems.position))

  const paymentRows = await tx
    .select({ payment: invoicePayments, accountName: cashAccounts.name })
    .from(invoicePayments)
    .innerJoin(cashAccounts, eq(cashAccounts.id, invoicePayments.accountId))
    .where(eq(invoicePayments.invoiceId, id))
    .orderBy(asc(invoicePayments.date), asc(invoicePayments.createdAt))
  const payments = await Promise.all(
    paymentRows.map(async ({ payment: p, accountName }) => {
      const settled = new D(p.amount).plus(p.withholdingAmount).toFixed(2)
      return {
        id: p.id,
        receiptNumber: p.receiptNumber,
        date: p.date,
        amount: p.amount,
        withholdingKind: p.withholdingKind,
        withholdingRate: p.withholdingRate,
        withholdingBase: p.withholdingBase,
        withholdingAmount: p.withholdingAmount,
        withholdingSlip: await fileSummary(tx, p.withholdingSlipFileId),
        accountName,
        reference: p.reference,
        notes: p.notes,
        settled,
        terbilang: terbilang(settled),
        needsEMeterai: needsEMeterai(settled),
      }
    }),
  )

  const [project] = invoice.projectId
    ? await tx
        .select({ id: projects.id, number: projects.number, name: projects.name })
        .from(projects)
        .where(eq(projects.id, invoice.projectId))
    : []
  const [term] = invoice.termId
    ? await tx
        .select({
          label: projectTerms.label,
          percent: projectTerms.percent,
          requiresBast: projectTerms.requiresBast,
        })
        .from(projectTerms)
        .where(eq(projectTerms.id, invoice.termId))
    : []
  const [quote] = invoice.quoteId
    ? await tx
        .select({ id: quotes.id, baseNumber: quotes.baseNumber, revision: quotes.revision })
        .from(quotes)
        .where(eq(quotes.id, invoice.quoteId))
    : []
  const [bast] = invoice.bastId
    ? await tx
        .select({
          id: basts.id,
          number: basts.number,
          date: basts.date,
          progress: basts.progress,
          status: basts.status,
        })
        .from(basts)
        .where(eq(basts.id, invoice.bastId))
    : []

  const balance = outstanding(invoice)
  const status = displayInvoiceStatus(invoice, today)
  const isOpen = invoice.status === 'sent' || invoice.status === 'partial'
  const reminder = isOpen ? await reminderFor(tx, invoice, balance, today) : null

  const {
    customerSnapshot,
    createdBy: _createdBy,
    customerId,
    projectId: _projectId,
    quoteId: _quoteId,
    ...fields
  } = invoice
  return {
    ...fields,
    customerId,
    customer: customerSnapshot,
    displayStatus: status,
    daysOverdue: isOpen ? Math.max(0, daysOverdue(invoice.dueDate, today)) : 0,
    balance,
    items,
    payments,
    project: project ?? null,
    term: term ?? null,
    quote: quote ? { id: quote.id, number: quoteNumber(quote.baseNumber, quote.revision) } : null,
    bast: bast ?? null,
    reminder,
    today,
  }
}

export type InvoiceDetail = Awaited<ReturnType<typeof getInvoice>>

async function reminderFor(tx: Tx, invoice: InvoiceRow, balance: string, today: string) {
  const settings = await getTenantSettings(tx)
  const [org] = await tx
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, invoice.tenantId))
  const text = invoiceReminderText({
    customerName: invoice.customerSnapshot.name,
    attention: invoice.attention,
    number: invoice.number,
    subject: invoice.subject,
    balance,
    dueDate: invoice.dueDate,
    today,
    companyName: org?.name ?? '',
    bank: settings.bankAccountNumber
      ? {
          name: settings.bankName,
          accountNumber: settings.bankAccountNumber,
          accountName: settings.bankAccountName,
        }
      : null,
  })
  return { phone: waPhone(invoice.customerSnapshot.phone), text }
}

const listColumns = {
  id: invoices.id,
  number: invoices.number,
  kind: invoices.kind,
  status: invoices.status,
  customerId: invoices.customerId,
  customerName: sql<string>`${invoices.customerSnapshot}->>'name'`,
  customerPhone: sql<string | null>`${invoices.customerSnapshot}->>'phone'`,
  subject: invoices.subject,
  projectId: invoices.projectId,
  projectNumber: projects.number,
  issueDate: invoices.issueDate,
  dueDate: invoices.dueDate,
  total: invoices.total,
  amountDue: invoices.amountDue,
  paidAmount: invoices.paidAmount,
  taxInvoiceNumber: invoices.taxInvoiceNumber,
}

type ListRow = { status: InvoiceStatus; dueDate: string; amountDue: string; paidAmount: string }

function withStatus<T extends ListRow>(rows: T[], today: string) {
  return rows.map((r) => {
    const isOpen = r.status === 'sent' || r.status === 'partial'
    return {
      ...r,
      displayStatus: displayInvoiceStatus(r, today),
      balance: outstanding(r),
      daysOverdue: isOpen ? Math.max(0, daysOverdue(r.dueDate, today)) : 0,
    }
  })
}

const emptyBuckets = () =>
  Object.fromEntries(agingBuckets.map((b) => [b, { amount: '0.00', count: 0 }])) as Record<
    AgingBucket,
    { amount: string; count: number }
  >

/** Open invoices summed into aging buckets. */
function bucketize(rows: { dueDate: string; balance: string }[], today: string) {
  const buckets = emptyBuckets()
  for (const r of rows) {
    const b = buckets[agingBucket(r.dueDate, today)]
    b.amount = new D(b.amount).plus(r.balance).toFixed(2)
    b.count += 1
  }
  return buckets
}

const openFilter = inArray(invoices.status, ['sent', 'partial'])

export async function listInvoices(tx: Tx, query: InvoiceListQuery) {
  const today = todayIn()
  const filters: (SQL | undefined)[] = [
    query.project ? eq(invoices.projectId, query.project) : undefined,
    query.customer ? eq(invoices.customerId, query.customer) : undefined,
  ]
  if (query.view === 'open') filters.push(openFilter)
  if (query.view === 'overdue') filters.push(openFilter, lt(invoices.dueDate, today))
  if (query.view === 'draft' || query.view === 'paid' || query.view === 'cancelled') {
    filters.push(eq(invoices.status, query.view))
  }
  const open = query.view === 'open' || query.view === 'overdue'
  const rows = await tx
    .select(listColumns)
    .from(invoices)
    .leftJoin(projects, eq(projects.id, invoices.projectId))
    .where(and(...filters))
    .orderBy(
      ...(open ? [asc(invoices.dueDate)] : [desc(invoices.issueDate), desc(invoices.createdAt)]),
    )

  const openRows = withStatus(
    await tx
      .select({
        status: invoices.status,
        dueDate: invoices.dueDate,
        amountDue: invoices.amountDue,
        paidAmount: invoices.paidAmount,
      })
      .from(invoices)
      .where(openFilter),
    today,
  )
  return {
    today,
    rows: withStatus(rows, today),
    summary: {
      receivable: { amount: sum(openRows.map((r) => r.balance)), count: openRows.length },
      buckets: bucketize(openRows, today),
    },
  }
}

/** Receivables per customer by days past due (FR-INV-7). */
export async function invoiceAging(tx: Tx) {
  const today = todayIn()
  const rows = withStatus(
    await tx
      .select(listColumns)
      .from(invoices)
      .leftJoin(projects, eq(projects.id, invoices.projectId))
      .where(openFilter)
      .orderBy(asc(invoices.dueDate)),
    today,
  )
  const byCustomer = new Map<string, typeof rows>()
  for (const r of rows) byCustomer.set(r.customerId, [...(byCustomer.get(r.customerId) ?? []), r])
  const customers = [...byCustomer.entries()]
    .map(([customerId, list]) => ({
      customerId,
      customerName: list[0]?.customerName ?? '',
      customerPhone: list[0]?.customerPhone ?? null,
      buckets: bucketize(list, today),
      total: sum(list.map((r) => r.balance)),
      invoices: list,
    }))
    .sort((a, b) => new D(b.total).comparedTo(a.total))
  return {
    today,
    customers,
    buckets: bucketize(rows, today),
    total: sum(rows.map((r) => r.balance)),
  }
}

/** Billing state of a project: each termin's invoice, retention, totals. */
export async function projectBilling(tx: Tx, projectId: string) {
  const project = await loadProject(tx, projectId)
  const today = todayIn()
  const terms = await tx
    .select({
      id: projectTerms.id,
      label: projectTerms.label,
      percent: projectTerms.percent,
      requiresBast: projectTerms.requiresBast,
    })
    .from(projectTerms)
    .where(eq(projectTerms.projectId, projectId))
    .orderBy(asc(projectTerms.position))
  const rows = withStatus(
    await tx
      .select({ ...listColumns, termId: invoices.termId })
      .from(invoices)
      .leftJoin(projects, eq(projects.id, invoices.projectId))
      .where(eq(invoices.projectId, projectId))
      .orderBy(asc(invoices.issueDate), asc(invoices.createdAt)),
    today,
  )
  const live = rows.filter((r) => r.status !== 'cancelled')
  return {
    retentionPercent: project.retentionPercent,
    terms: terms.map((t) => ({
      ...t,
      invoice: live.find((r) => r.termId === t.id) ?? null,
    })),
    invoices: rows,
    retention: await retentionSummary(tx, projectId),
    /** Signed BASTs, so a termin that needs one shows whether it can be billed. */
    signedBasts: await signedBasts(tx, [projectId]),
    // A retention invoice bills part of a termin invoice's total again, so it isn't added.
    billed: sum(live.filter((r) => r.kind !== 'retention').map((r) => r.total)),
    paid: sum(live.map((r) => r.paidAmount)),
    balance: sum(live.filter((r) => r.status !== 'draft').map((r) => r.balance)),
  }
}

// ── Reminders (FR-INV-6) ──

/** Days before the due date the first reminder goes out. */
export const dueSoonDays = 3
/** How often an overdue invoice is reminded again. */
export const overdueRepeatDays = 7

/**
 * In-app reminders for open invoices: once when one is about to fall due,
 * then weekly while it is overdue. Returns what was created, for the email.
 */
export async function createInvoiceReminders(tx: Tx, today = todayIn()) {
  const open = await tx
    .select({
      id: invoices.id,
      number: invoices.number,
      customerName: sql<string>`${invoices.customerSnapshot}->>'name'`,
      dueDate: invoices.dueDate,
      amountDue: invoices.amountDue,
      paidAmount: invoices.paidAmount,
    })
    .from(invoices)
    .where(and(openFilter, lte(invoices.dueDate, addDays(today, dueSoonDays))))
    .orderBy(asc(invoices.dueDate))
  if (open.length === 0) return []

  const recent = await tx
    .select({
      invoiceId: notifications.invoiceId,
      kind: notifications.kind,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(
      and(
        inArray(
          notifications.invoiceId,
          open.map((i) => i.id),
        ),
        inArray(notifications.kind, ['invoice_due_soon', 'invoice_overdue']),
      ),
    )
  const repeatAfter = Date.parse(`${addDays(today, -overdueRepeatDays + 1)}T00:00:00+07:00`)

  const created: {
    kind: 'invoice_due_soon' | 'invoice_overdue'
    number: string
    customerName: string
    dueDate: string
    balance: string
    days: number
  }[] = []
  for (const invoice of open) {
    const days = daysOverdue(invoice.dueDate, today)
    const kind = days > 0 ? 'invoice_overdue' : 'invoice_due_soon'
    const sent = recent.filter((n) => n.invoiceId === invoice.id && n.kind === kind)
    const already =
      kind === 'invoice_due_soon'
        ? sent.length > 0
        : sent.some((n) => n.createdAt.getTime() >= repeatAfter)
    if (already) continue
    const balance = outstanding(invoice)
    const title =
      kind === 'invoice_overdue'
        ? `Invoice ${invoice.number} lewat ${days} hari`
        : days === 0
          ? `Invoice ${invoice.number} jatuh tempo hari ini`
          : `Invoice ${invoice.number} jatuh tempo ${formatLongDate(invoice.dueDate)}`
    await notify(tx, {
      kind,
      title,
      body: `${invoice.customerName} · sisa ${formatRupiah(balance)}`,
      invoiceId: invoice.id,
    })
    created.push({
      kind,
      number: invoice.number,
      customerName: invoice.customerName,
      dueDate: invoice.dueDate,
      balance,
      days: Math.max(0, days),
    })
  }
  return created
}

/** Open receivables for the dashboard: total, and what falls due in the next 7 days. */
export async function receivableSummary(tx: Tx) {
  const today = todayIn()
  const rows = withStatus(
    await tx
      .select({
        status: invoices.status,
        dueDate: invoices.dueDate,
        amountDue: invoices.amountDue,
        paidAmount: invoices.paidAmount,
      })
      .from(invoices)
      .where(openFilter),
    today,
  )
  const week = addDays(today, 7)
  const dueThisWeek = rows.filter((r) => r.dueDate >= today && r.dueDate <= week)
  return {
    receivable: { amount: sum(rows.map((r) => r.balance)), count: rows.length },
    dueThisWeek: { amount: sum(dueThisWeek.map((r) => r.balance)), count: dueThisWeek.length },
    overdue: {
      amount: sum(rows.filter((r) => r.displayStatus === 'overdue').map((r) => r.balance)),
      count: rows.filter((r) => r.displayStatus === 'overdue').length,
    },
  }
}
