// Faktur pajak keluaran per masa pajak: which invoices with PPN still need a faktur in
// Coretax, the XML import file for them, and a reminder before the upload deadline (the
// 20th). The NSFP itself comes back from Coretax and is typed in on the invoice.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import {
  buyerIssues,
  type CoretaxBuyer,
  type CoretaxInvoice,
  type CoretaxSeller,
  type CustomerTaxIdKind,
  coretaxXml,
  currentTaxMonth,
  formatTaxMonth,
  sellerIssues,
  uploadDeadline,
  type VatCollector,
} from './coretax'
import { DomainError } from './errors'
import { formatLongDate } from './invoicing'
import type { CoretaxSettings } from './schemas'
import { getTenantSettings } from './settings'

const { customers, invoiceItems, invoices, notifications, tenantSettings } = schema
const currentTenant = sql`current_setting('app.tenant_id', true)`

/** Invoices that need a faktur: sent (paid or not) and carrying PPN. */
const needsFaktur = and(
  inArray(invoices.status, ['sent', 'partial', 'paid']),
  ne(invoices.taxMode, 'none'),
  sql`${invoices.tax} > 0`,
)
/** Cancelled after its faktur went to Coretax: that faktur must be cancelled there too. */
const fakturToCancel = and(
  eq(invoices.status, 'cancelled'),
  ne(invoices.taxMode, 'none'),
  sql`${invoices.tax} > 0`,
  or(isNotNull(invoices.taxInvoiceNumber), isNotNull(invoices.taxExportedAt)),
)
const fakturDate = sql<string>`coalesce(${invoices.taxInvoiceDate}, ${invoices.issueDate})`
const inMonth = (month: string) => sql`to_char(${fakturDate}, 'YYYY-MM') = ${month}`

const rowColumns = {
  id: invoices.id,
  number: invoices.number,
  date: fakturDate,
  issueDate: invoices.issueDate,
  status: invoices.status,
  taxMode: invoices.taxMode,
  taxRate: invoices.taxRate,
  taxBase: invoices.taxBase,
  subtotal: invoices.subtotal,
  tax: invoices.tax,
  taxInvoiceNumber: invoices.taxInvoiceNumber,
  taxExportedAt: invoices.taxExportedAt,
  customerId: customers.id,
  // The faktur goes out now, so it uses the customer as it is today.
  buyerName: customers.name,
  buyerAddress: customers.address,
  buyerEmail: customers.email,
  buyerTaxId: customers.npwp,
  buyerTaxIdKind: customers.taxIdKind,
  buyerNitku: customers.nitku,
  vatCollector: customers.vatCollector,
}

type BuyerColumns = {
  buyerName: string
  buyerAddress: string | null
  buyerEmail: string | null
  buyerTaxId: string | null
  buyerTaxIdKind: CustomerTaxIdKind
  buyerNitku: string | null
  vatCollector: VatCollector | null
}

const buyerOf = (r: BuyerColumns): CoretaxBuyer => ({
  name: r.buyerName,
  address: r.buyerAddress,
  email: r.buyerEmail,
  taxIdKind: r.buyerTaxIdKind,
  taxId: r.buyerTaxId,
  nitku: r.buyerNitku,
  vatCollector: r.vatCollector,
})

async function seller(tx: Tx) {
  const s = await getTenantSettings(tx)
  const value: CoretaxSeller = { npwp: s.npwp, nitku: s.nitku, itemKind: s.coretaxItemKind }
  return { ...value, issues: sellerIssues(value) }
}

export const fakturStatuses = ['ready', 'incomplete', 'exported', 'done', 'cancelled'] as const
export type FakturStatus = (typeof fakturStatuses)[number]

/** The masa pajak: every invoice with PPN dated in it, and how far each is with Coretax. */
export async function listTaxInvoices(tx: Tx, month: string) {
  const company = await seller(tx)
  const found = await tx
    .select(rowColumns)
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(or(needsFaktur, fakturToCancel), inMonth(month)))
    .orderBy(asc(fakturDate), asc(invoices.number))
  const [drafts] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(invoices)
    .where(and(eq(invoices.status, 'draft'), ne(invoices.taxMode, 'none'), inMonth(month)))

  const rows = found.map((r) => {
    const cancelled = r.status === 'cancelled'
    const issues = cancelled ? [] : buyerIssues(buyerOf(r))
    const status: FakturStatus = cancelled
      ? 'cancelled'
      : r.taxInvoiceNumber
        ? 'done'
        : issues.length > 0
          ? 'incomplete'
          : r.taxExportedAt
            ? 'exported'
            : 'ready'
    return {
      id: r.id,
      number: r.number,
      date: r.date,
      invoiceStatus: r.status,
      customerId: r.customerId,
      customerName: r.buyerName,
      taxId: r.buyerTaxId,
      taxIdKind: r.buyerTaxIdKind,
      taxBase: r.taxBase,
      tax: r.tax,
      taxInvoiceNumber: r.taxInvoiceNumber,
      taxExportedAt: r.taxExportedAt,
      issues,
      status,
    }
  })
  // A cancelled invoice is listed so its faktur gets cancelled, but owes no PPN.
  const live = rows.filter((r) => r.status !== 'cancelled')
  const sum = (key: 'taxBase' | 'tax') =>
    live.reduce((total, r) => total.plus(r[key]), new Decimal(0)).toFixed(2)
  return {
    month,
    deadline: uploadDeadline(month),
    seller: {
      npwp: company.npwp,
      nitku: company.nitku,
      itemKind: company.itemKind,
      issues: company.issues,
    },
    rows,
    drafts: drafts?.count ?? 0,
    totals: {
      taxBase: sum('taxBase'),
      tax: sum('tax'),
      withoutNumber: live.filter((r) => !r.taxInvoiceNumber).length,
      live: live.length,
      toCancel: rows.length - live.length,
    },
  }
}

/**
 * The Coretax import file for the chosen invoices, which are then marked as exported.
 * Refuses the whole file when one of them can't be a faktur yet, so nothing half-done
 * reaches Coretax.
 */
export async function exportCoretax(tx: Tx, ids: string[], now = new Date()) {
  const company = await seller(tx)
  if (company.issues.length > 0) throw new DomainError('invalid_input', company.issues.join('. '))
  const unique = [...new Set(ids)]
  const rows = await tx
    .select(rowColumns)
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(inArray(invoices.id, unique), needsFaktur))
    .orderBy(asc(fakturDate), asc(invoices.number))
  if (rows.length !== unique.length) {
    throw new DomainError(
      'invalid_state',
      'Sebagian invoice tidak perlu faktur pajak: masih draf, dibatalkan, atau tanpa PPN.',
    )
  }
  const problems = rows.flatMap((r) =>
    buyerIssues(buyerOf(r)).map((issue) => `${r.number}: ${issue}`),
  )
  if (problems.length > 0) throw new DomainError('invalid_input', problems.join('. '))

  const items = await tx
    .select({
      invoiceId: invoiceItems.invoiceId,
      description: invoiceItems.description,
      qty: invoiceItems.qty,
      unit: invoiceItems.unit,
      unitPrice: invoiceItems.unitPrice,
      discount: invoiceItems.discount,
      amount: invoiceItems.amount,
    })
    .from(invoiceItems)
    .where(inArray(invoiceItems.invoiceId, unique))
    .orderBy(asc(invoiceItems.position))
  const faktur: CoretaxInvoice[] = rows.map((r) => ({
    number: r.number,
    date: r.date,
    taxMode: r.taxMode,
    taxRate: r.taxRate,
    taxBase: r.taxBase,
    tax: r.tax,
    buyer: buyerOf(r),
    lines: items.filter((i) => i.invoiceId === r.id),
  }))
  const xml = coretaxXml(company, faktur)

  await tx.update(invoices).set({ taxExportedAt: now }).where(inArray(invoices.id, unique))
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))]
  const label = months.length === 1 ? months[0] : rows[0]?.date.slice(0, 7)
  return { xml, filename: `faktur-keluaran-${label}.xml`, count: rows.length }
}

export async function updateCoretaxSettings(tx: Tx, data: CoretaxSettings) {
  await getTenantSettings(tx)
  await tx
    .update(tenantSettings)
    .set({ nitku: data.nitku, coretaxItemKind: data.itemKind, updatedAt: new Date() })
    .where(eq(tenantSettings.tenantId, currentTenant))
  return data
}

/**
 * From the 15th to the 20th: when last month's invoices with PPN still have no faktur number,
 * a bell notification says how many and when the upload closes. Twice at most: from the 15th
 * and again from the 19th.
 */
export async function createTaxInvoiceReminders(tx: Tx, today: string, now = new Date()) {
  const day = Number(today.slice(8, 10))
  if (day < 15 || day > 20) return null
  const month = currentTaxMonth(today)
  const [pending] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(invoices)
    .where(and(needsFaktur, inMonth(month), isNull(invoices.taxInvoiceNumber)))
  const count = pending?.count ?? 0
  if (count === 0) return null
  const since = new Date(`${today.slice(0, 8)}${day >= 19 ? '19' : '15'}T00:00:00+07:00`)
  const [sent] = await tx
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.kind, 'tax_invoice_due'), gte(notifications.createdAt, since)))
    .limit(1)
  if (sent) return null
  await tx.insert(notifications).values({
    kind: 'tax_invoice_due',
    title: `Faktur pajak masa ${formatTaxMonth(month)}: ${count} invoice belum ada nomor faktur`,
    body: `Unggah ke Coretax paling lambat ${formatLongDate(uploadDeadline(month))}, lalu isi NSFP-nya di Fabrikasi.`,
    createdAt: now,
  })
  return { month, count }
}
