// Turns a snapshot of the old IJT app into rows for one Fabrikasi tenant, plus
// the totals the result must reconcile to. Pure: no database, so every rule
// here is unit tested.
import { guessCategoryName, otherCategoryName } from '@fabrikasi/core/cashbook'
import { formatRupiah } from '@fabrikasi/core/money'
import { formatDocumentNumber, numberFormatProblem } from '@fabrikasi/core/numbering'
import type {
  IjtCashEntry,
  IjtCustomer,
  IjtInvoice,
  IjtLine,
  IjtPayment,
  IjtQuotation,
  IjtSnapshot,
  IjtUser,
} from './source'

// ── Money in whole sen, exact ──

export function toSen(value: string): bigint {
  const text = value.trim()
  const negative = text.startsWith('-')
  const [whole = '0', fraction = ''] = text.replace(/^[-+]/, '').split('.')
  const sen = BigInt(whole || '0') * 100n + BigInt(`${fraction}00`.slice(0, 2))
  return negative ? -sen : sen
}

export function fromSen(sen: bigint): string {
  const negative = sen < 0n
  const abs = negative ? -sen : sen
  return `${negative ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`
}

const rupiah = (sen: bigint) => formatRupiah(fromSen(sen))
/** The latest of some YYYY-MM-DD dates. */
const latest = (...dates: string[]) => dates.toSorted().at(-1) ?? ''
const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n)

function groupBy<T, K>(items: T[], key: (item: T) => K) {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const k = key(item)
    const group = groups.get(k)
    if (group) group.push(item)
    else groups.set(k, [item])
  }
  return groups
}

// ── Planned rows ──

export interface Snapshot {
  name: string
  phone: string | null
  email: string | null
  address: string | null
  npwp: string | null
  pkp: boolean
}

export interface PlannedCustomer extends Snapshot {
  key: string
  contactName: string | null
  createdAt: Date
}

export interface PlannedVendor {
  name: string
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  notes: string | null
  createdAt: Date
}

export interface PlannedLine {
  description: string
  qty: string
  unit: string
  unitPrice: string
  discount: string
  amount: string
}

interface PlannedDocument {
  key: string
  customerKey: string
  snapshot: Snapshot
  attention: string | null
  subject: string
  issueDate: string
  taxMode: 'none' | 'ppn'
  taxRate: string
  subtotal: string
  discount: string
  taxBase: string
  tax: string
  total: string
  createdAt: Date
  updatedAt: Date
  lines: PlannedLine[]
}

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'cancelled'
export type InvoiceStatus = 'draft' | 'sent' | 'partial' | 'paid' | 'cancelled'

export interface PlannedQuote extends PlannedDocument {
  baseNumber: string
  status: QuoteStatus
  validUntil: string
  terms: string | null
  sentAt: Date | null
  decidedAt: Date | null
}

export interface PlannedInvoice extends PlannedDocument {
  number: string
  status: InvoiceStatus
  dueDate: string
  quoteKey: string | null
  notes: string | null
  amountDue: string
  paidAmount: string
  sentAt: Date | null
  paidAt: string | null
  cancelledAt: Date | null
}

export interface PlannedPayment {
  invoiceKey: string
  invoiceNumber: string
  customerName: string
  receiptNumber: string
  /** `ijt`: the kwitansi made in the old app; `new`: numbered by this import. */
  receiptFrom: 'ijt' | 'new'
  date: string
  amount: string
  reference: string | null
  notes: string | null
  createdAt: Date
}

export interface PlannedCashEntry {
  date: string
  direction: 'in' | 'out'
  amount: string
  description: string
  category: string
  /** A balance carried over between the old app's sheets, not a real movement. */
  adjustment: boolean
  createdAt: Date
}

export interface SettingsPatch {
  companyAddress: string
  companyEmail: string
  companyWebsite: string
  companyContact: string
  bankName: string
  bankAccountName: string
  bankAccountNumber: string
  npwp: string
  signerName: string
  signerTitle: string
  documentCity: string
}

export interface NumberFormat {
  docType: 'quote' | 'invoice' | 'receipt'
  format: string
  /** Highest running number already used, so new documents continue after it. */
  lastValue: number
}

export interface ImportPlan {
  companyName: string | null
  customers: PlannedCustomer[]
  vendors: PlannedVendor[]
  quotes: PlannedQuote[]
  invoices: PlannedInvoice[]
  payments: PlannedPayment[]
  cash: {
    accountName: string
    openingBalance: string
    closingBalance: string
    entries: PlannedCashEntry[]
  }
  /** Archived account holding invoice payments; see the note in `planPayments`. */
  paymentAccountName: string
  /** Blank fields of the tenant's settings get these values. */
  settings: Partial<SettingsPatch>
  numberFormats: NumberFormat[]
  signature: { bytes: Uint8Array; contentType: string } | null
  /** What the tenant must add up to after the import. */
  expected: {
    customers: number
    vendors: number
    quotes: number
    quoteTotal: string
    invoices: number
    invoiceTotal: string
    payments: number
    paymentTotal: string
    cashEntries: number
    cashClosing: string
  }
  /** Decisions taken and data problems found, in plain words. */
  notes: string[]
  /** What stays behind in the old app, and why. */
  leftBehind: { what: string; count: number; why: string }[]
  team: IjtUser[]
}

export class ImportError extends Error {}

// ── Helpers ──

const clean = (value: string | null | undefined) => {
  const text = value?.replace(/\r\n?/g, '\n').trim()
  return text ? text : null
}

/** The address with the city added when it doesn't mention it already. */
function fullAddress(address: string | null, city: string | null) {
  const a = clean(address)
  const c = clean(city)
  if (!c) return a
  if (!a) return c
  return a.toLowerCase().includes(c.toLowerCase()) ? a : `${a}, ${c}`
}

function snapshotOf(customer: PlannedCustomer): Snapshot {
  const { name, phone, email, address, npwp, pkp } = customer
  return { name, phone, email, address, npwp, pkp }
}

/** PPN as the old app charged it: a rate of the price after discounts. */
function taxOf(taxBase: bigint, tax: bigint) {
  if (tax === 0n || taxBase === 0n) return { taxMode: 'none' as const, taxRate: '0.00' }
  // Rate in hundredths of a percent, rounded half up.
  const basisPoints = (tax * 10000n * 2n + taxBase) / (taxBase * 2n)
  return { taxMode: 'ppn' as const, taxRate: fromSen(basisPoints) }
}

function planLines(items: IjtLine[]): PlannedLine[] {
  return items.map((item) => ({
    description: clean(item.description) ?? '-',
    qty: item.quantity,
    unit: clean(item.unit) ?? 'unit',
    unitPrice: item.unitPrice,
    discount: item.discount,
    amount: item.subtotal,
  }))
}

/** Amounts shared by quotes and invoices, in Fabrikasi's terms. */
function documentAmounts(doc: IjtQuotation | IjtInvoice, notes: string[]) {
  const discount = toSen(doc.discountAmount)
  if (discount !== 0n) {
    notes.push(
      `${doc.number}: diskon dokumen ${rupiah(discount)} digabung ke subtotal, karena Fabrikasi hanya mengenal diskon per baris.`,
    )
  }
  const subtotal = toSen(doc.subtotal) - discount
  const tax = toSen(doc.taxAmount)
  const lineDiscounts = sum(doc.items.map((i) => toSen(i.discount)))
  if (subtotal + tax !== toSen(doc.total)) {
    throw new ImportError(
      `${doc.number}: total ${rupiah(toSen(doc.total))} tidak sama dengan subtotal + PPN (${rupiah(subtotal + tax)})`,
    )
  }
  return {
    subtotal: fromSen(subtotal),
    discount: fromSen(lineDiscounts),
    taxBase: fromSen(subtotal),
    tax: fromSen(tax),
    total: doc.total,
    ...taxOf(subtotal, tax),
  }
}

// ── Customers and vendors ──

function planCustomers(snapshot: IjtSnapshot, notes: string[]) {
  const used = new Set([
    ...snapshot.quotations.map((q) => q.customerId),
    ...snapshot.invoices.map((i) => i.customerId),
  ])
  const kept = snapshot.customers.filter((c) => !c.deleted || used.has(c.id))
  const dropped = snapshot.customers.length - kept.length
  const restored = kept.filter((c) => c.deleted)
  if (restored.length > 0) {
    notes.push(
      `Customer yang sudah dihapus tapi masih dipakai dokumen ikut dibawa: ${restored.map((c) => c.name).join(', ')}.`,
    )
  }
  const withNotes = kept.filter((c) => clean(c.notes))
  if (withNotes.length > 0) {
    notes.push(
      `Catatan customer tidak dibawa (Fabrikasi belum punya kolomnya): ${withNotes.map((c) => c.name).join(', ')}.`,
    )
  }
  const customers: PlannedCustomer[] = kept.map((c: IjtCustomer) => ({
    key: c.id,
    name: clean(c.name) ?? 'Tanpa nama',
    contactName: clean(c.picName),
    phone: clean(c.phone),
    email: clean(c.email),
    address: fullAddress(c.address, c.city),
    npwp: clean(c.npwp),
    pkp: c.isPkp,
    createdAt: c.createdAt,
  }))
  return { customers, dropped }
}

function planVendors(snapshot: IjtSnapshot) {
  const kept = snapshot.vendors.filter((v) => !v.deleted)
  const vendors: PlannedVendor[] = kept.map((v) => ({
    name: clean(v.name) ?? 'Tanpa nama',
    contactName: clean(v.picName),
    phone: clean(v.phone),
    email: clean(v.email),
    address: fullAddress(v.address, v.city),
    notes: clean(v.notes),
    createdAt: v.createdAt,
  }))
  return { vendors, dropped: snapshot.vendors.length - kept.length }
}

// ── Quotes and invoices ──

const quoteStatuses: Record<string, QuoteStatus> = {
  draft: 'draft',
  sent: 'sent',
  accepted: 'accepted',
  rejected: 'rejected',
  cancelled: 'cancelled',
  // Fabrikasi works out "kedaluwarsa" from the validity date.
  expired: 'sent',
}

function planQuotes(
  snapshot: IjtSnapshot,
  customers: Map<string, PlannedCustomer>,
  notes: string[],
) {
  return snapshot.quotations.map((q): PlannedQuote => {
    const customer = customers.get(q.customerId)
    if (!customer) throw new ImportError(`${q.number}: customer ${q.customerId} tidak ada`)
    const status = quoteStatuses[q.status]
    if (!status) throw new ImportError(`${q.number}: status "${q.status}" tidak dikenal`)
    const decided = status === 'accepted' || status === 'rejected'
    return {
      key: q.id,
      baseNumber: q.number,
      status,
      customerKey: customer.key,
      // The old app printed the customer as it is now, not a copy taken when the quote was made.
      snapshot: snapshotOf(customer),
      attention: customer.contactName ?? clean(q.customerSnapshot?.picName),
      // The old app printed the quote's notes as "Hal.".
      subject: clean(q.notes) ?? 'PENAWARAN HARGA',
      issueDate: q.date,
      validUntil: latest(q.date, q.validUntil),
      terms: clean(q.termsConditions),
      ...documentAmounts(q, notes),
      sentAt: status === 'draft' ? null : q.createdAt,
      decidedAt: decided ? q.updatedAt : null,
      createdAt: q.createdAt,
      updatedAt: q.updatedAt,
      lines: planLines(q.items),
    }
  })
}

const invoiceStatuses: Record<string, InvoiceStatus> = {
  draft: 'draft',
  sent: 'sent',
  partial: 'partial',
  paid: 'paid',
  // Fabrikasi works out "jatuh tempo" from the due date.
  overdue: 'sent',
  cancelled: 'cancelled',
}

function planInvoices(
  snapshot: IjtSnapshot,
  customers: Map<string, PlannedCustomer>,
  quotes: Map<string, PlannedQuote>,
  notes: string[],
) {
  return snapshot.invoices.map((inv: IjtInvoice): PlannedInvoice => {
    const customer = customers.get(inv.customerId)
    if (!customer) throw new ImportError(`${inv.number}: customer ${inv.customerId} tidak ada`)
    const mapped = invoiceStatuses[inv.status]
    if (!mapped) throw new ImportError(`${inv.number}: status "${inv.status}" tidak dikenal`)

    const amounts = documentAmounts(inv, notes)
    const due = toSen(amounts.total)
    const payments = snapshot.payments.filter((p) => p.invoiceId === inv.id)
    const paid = sum(payments.map((p) => toSen(p.amount)))
    if (paid > due) {
      throw new ImportError(
        `${inv.number}: pembayaran ${rupiah(paid)} melebihi total invoice ${rupiah(due)}`,
      )
    }
    if (paid !== toSen(inv.paidAmount)) {
      notes.push(
        `${inv.number}: kolom terbayar di aplikasi lama ${rupiah(toSen(inv.paidAmount))}, tapi jumlah pembayarannya ${rupiah(paid)}. Dipakai jumlah pembayaran.`,
      )
    }

    let status = mapped
    if (mapped === 'sent' || mapped === 'partial' || mapped === 'paid') {
      status = paid === due ? 'paid' : paid > 0n ? 'partial' : 'sent'
      if (status !== mapped && inv.status !== 'overdue') {
        notes.push(`${inv.number}: status "${inv.status}" jadi "${status}" sesuai pembayarannya.`)
      }
    } else if (paid > 0n) {
      notes.push(`${inv.number}: invoice ${mapped} tapi punya pembayaran ${rupiah(paid)}.`)
    }

    const quote = inv.quotationId ? quotes.get(inv.quotationId) : undefined
    const firstLine = inv.items[0]?.description.split('\n')[0]?.trim().slice(0, 120)
    const lastPayment =
      payments
        .map((p) => p.paidAt)
        .sort()
        .at(-1) ?? null
    return {
      key: inv.id,
      number: inv.number,
      status,
      customerKey: customer.key,
      snapshot: snapshotOf(customer),
      attention: customer.contactName ?? clean(inv.customerSnapshot?.picName),
      subject:
        clean(inv.notes) ??
        (quote && quote.subject !== 'PENAWARAN HARGA' ? quote.subject : null) ??
        (firstLine || 'Invoice'),
      issueDate: inv.date,
      dueDate: latest(inv.date, inv.dueDate),
      quoteKey: quote?.key ?? null,
      // The old app printed the invoice's notes as "Catatan".
      notes: clean(inv.notes),
      ...amounts,
      amountDue: amounts.total,
      paidAmount: fromSen(paid),
      sentAt: status === 'draft' ? null : inv.createdAt,
      paidAt: status === 'paid' ? lastPayment : null,
      cancelledAt: status === 'cancelled' ? inv.updatedAt : null,
      createdAt: inv.createdAt,
      updatedAt: inv.updatedAt,
      lines: planLines(inv.items),
    }
  })
}

// ── Document numbers ──

const ijtDefaultFormats = {
  quote: '{####}/QUOTE/IJT/{ROMAN}/{YYYY}',
  invoice: 'INV/{YYYY}/{MM}/{####}',
  receipt: 'KW/{YYYY}/{####}',
} as const
const ijtFormatKeys = { quote: 'quotation', invoice: 'invoice', receipt: 'receipt' } as const

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Highest running number among `numbers` written in `format`, as the old app counted. */
export function maxSequence(numbers: string[], format: string) {
  let pattern = ''
  let last = 0
  for (const m of format.matchAll(/\{(#+|ROMAN|YYYY|YY|MM|DD)\}/g)) {
    pattern += escapeRegExp(format.slice(last, m.index))
    const token = m[1] ?? ''
    pattern += token.startsWith('#')
      ? '(\\d+)'
      : token === 'ROMAN'
        ? '[IVX]+'
        : token === 'YYYY'
          ? '\\d{4}'
          : '\\d{2}'
    last = (m.index ?? 0) + m[0].length
  }
  const regex = new RegExp(`^${pattern}${escapeRegExp(format.slice(last))}$`)
  let max = 0
  for (const number of numbers) {
    const value = Number(number.match(regex)?.[1] ?? 0)
    if (value > max) max = value
  }
  return max
}

function numberFormats(snapshot: IjtSnapshot, notes: string[]) {
  const stored = (snapshot.company?.numberingFormats ?? {}) as Record<string, unknown>
  const numbers = {
    quote: snapshot.quotations.map((q) => q.number),
    invoice: snapshot.invoices.map((i) => i.number),
    receipt: snapshot.receipts.map((r) => r.number),
  }
  return (['quote', 'invoice', 'receipt'] as const).flatMap((docType): NumberFormat[] => {
    const value = stored[ijtFormatKeys[docType]]
    const format = typeof value === 'string' && value ? value : ijtDefaultFormats[docType]
    const problem = numberFormatProblem(format, 'never')
    if (problem) {
      notes.push(`Format nomor ${docType} "${format}" tidak dipakai: ${problem}.`)
      return []
    }
    return [{ docType, format, lastValue: maxSequence(numbers[docType], format) }]
  })
}

// ── Payments ──

/**
 * Invoice payments. In Fabrikasi a payment is money received into an account,
 * but the old app kept payments apart from its cash book, and the two don't
 * line up (different dates and amounts). The payments go into one archived
 * account so the cash book keeps its exact balance and the dashboard doesn't
 * count the money twice.
 */
function planPayments(
  snapshot: IjtSnapshot,
  invoices: Map<string, PlannedInvoice>,
  receiptFormat: NumberFormat | undefined,
  notes: string[],
) {
  const used = new Set<string>()
  const taken = new Set(snapshot.receipts.map((r) => r.number))
  let seq = receiptFormat?.lastValue ?? 0
  const sourceInvoices = new Map(snapshot.invoices.map((i) => [i.id, i]))

  const payments = snapshot.payments.map((p: IjtPayment): PlannedPayment => {
    const invoice = invoices.get(p.invoiceId)
    const source = sourceInvoices.get(p.invoiceId)
    if (!invoice || !source) throw new ImportError(`Pembayaran ${p.id}: invoice tidak ada`)
    const amount = toSen(p.amount)
    if (amount <= 0n)
      throw new ImportError(`Pembayaran ${invoice.number}: jumlahnya ${rupiah(amount)}`)

    const sameAmount = snapshot.receipts.filter(
      (r) => !used.has(r.id) && toSen(r.amount) === amount,
    )
    const receipt =
      sameAmount.find((r) => r.invoiceId === p.invoiceId) ??
      sameAmount.find(
        (r) =>
          r.invoiceId === null &&
          r.customerId === source.customerId &&
          r.purpose.includes(invoice.number),
      )

    let receiptNumber: string
    if (receipt) {
      used.add(receipt.id)
      receiptNumber = receipt.number
    } else {
      if (!receiptFormat) throw new ImportError('Format nomor kwitansi tidak ada')
      do {
        seq += 1
        receiptNumber = formatDocumentNumber(receiptFormat.format, {
          seq,
          date: p.paidAt,
          code: '',
        })
      } while (taken.has(receiptNumber))
      taken.add(receiptNumber)
      notes.push(
        `Pembayaran ${invoice.number} (${rupiah(amount)}, ${p.paidAt}) tidak punya kwitansi di aplikasi lama; diberi nomor baru ${receiptNumber}.`,
      )
    }

    return {
      invoiceKey: invoice.key,
      invoiceNumber: invoice.number,
      customerName: invoice.snapshot.name,
      receiptNumber,
      receiptFrom: receipt ? 'ijt' : 'new',
      date: p.paidAt,
      amount: p.amount,
      reference: clean([p.method, p.reference].filter(Boolean).join(' · ')),
      notes: clean(p.notes),
      createdAt: p.createdAt,
    }
  })

  const leftover = snapshot.receipts.filter((r) => !used.has(r.id))
  for (const r of leftover) {
    notes.push(
      `Kwitansi ${r.number} (${rupiah(toSen(r.amount))}) tidak dibawa: tidak cocok dengan pembayaran mana pun.`,
    )
  }
  if (receiptFormat) receiptFormat.lastValue = seq
  return { payments, leftoverReceipts: leftover.length }
}

// ── Cash book ──

/** Out categories by the old app's slugs. Money in is guessed from the description. */
const outCategories: Record<string, string> = {
  'listrik-air-internet': 'Listrik, air & internet',
  gaji: 'Upah & gaji',
  transport: 'Transport & BBM',
  makan: 'Konsumsi',
  sewa: 'Sewa tempat',
  atk: 'ATK & administrasi',
  maintenance: 'Perawatan alat',
  'pajak-op': 'Pajak',
  material: 'Material',
  lain: otherCategoryName,
}

export const adjustmentCategory = 'Penyesuaian saldo'

const signed = (e: IjtCashEntry) => (e.type === 'CREDIT' ? toSen(e.amount) : -toSen(e.amount))
const previousBalance = (e: IjtCashEntry) => toSen(e.balance) - signed(e)
const byDate = (a: IjtCashEntry, b: IjtCashEntry) =>
  a.date.localeCompare(b.date) ||
  a.createdAt.getTime() - b.createdAt.getTime() ||
  a.id.localeCompare(b.id)

/**
 * The order the old app's balances were written in. Each Excel import was one
 * batch (same `created_at`) whose rows chain by balance: a row's balance minus
 * its own amount is the row before it. Same-day rows follow that chain.
 */
function chainOrder(rows: IjtCashEntry[]) {
  const rank = new Map<string, number>()
  const batches = groupBy(rows, (r) => r.createdAt.getTime())
  for (const batch of batches.values()) {
    const sorted = [...batch].sort(byDate)
    const balances = new Set(batch.map((r) => toSen(r.balance)))
    const next = groupBy(batch, (r) => previousBalance(r))
    const starts = batch.filter((r) => !balances.has(previousBalance(r)))
    const visited = new Set<string>()
    let current: IjtCashEntry | undefined = starts.length === 1 ? starts[0] : undefined
    while (visited.size < batch.length) {
      current ??= sorted.find((r) => !visited.has(r.id))
      if (!current) break
      visited.add(current.id)
      rank.set(current.id, visited.size)
      const from: IjtCashEntry = current
      current = (next.get(toSen(from.balance)) ?? [])
        .filter((r) => !visited.has(r.id) && r.date >= from.date)
        .sort(byDate)[0]
    }
  }
  return [...rows].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0),
  )
}

/**
 * The balance the old app shows as current: the stored balance on its latest
 * day that no other row continues from. Worked out apart from `planCash`, so
 * the reconciliation checks the plan instead of repeating it.
 */
export function oldAppClosingBalance(rows: IjtCashEntry[]) {
  const lastDate = latest(...rows.map((r) => r.date))
  const lastDay = rows.filter((r) => r.date === lastDate)
  const continued = new Set(rows.map((r) => previousBalance(r)))
  const end = lastDay.find((r) => !continued.has(toSen(r.balance))) ?? lastDay.at(-1)
  return end ? toSen(end.balance) : 0n
}

/**
 * The cash book as one account whose balance after every row equals the
 * balance the old app stored. Exact duplicates (an import run twice) are
 * dropped; where the stored balances jump between sheets, a labelled
 * adjustment carries the difference.
 */
function planCash(snapshot: IjtSnapshot, notes: string[]) {
  const seen = new Set<string>()
  const unique: IjtCashEntry[] = []
  const duplicates: IjtCashEntry[] = []
  // Keep the copy from the biggest import, whose balances chain with its neighbours;
  // a repeat usually comes from a small trial import.
  const batchSize = new Map<number, number>()
  for (const r of snapshot.cashBook) {
    batchSize.set(r.createdAt.getTime(), (batchSize.get(r.createdAt.getTime()) ?? 0) + 1)
  }
  const size = (r: IjtCashEntry) => batchSize.get(r.createdAt.getTime()) ?? 0
  for (const row of [...snapshot.cashBook].sort(
    (a, b) =>
      size(b) - size(a) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  )) {
    const key = [
      row.date,
      row.description.trim(),
      row.type,
      toSen(row.amount),
      toSen(row.balance),
    ].join('|')
    if (seen.has(key)) duplicates.push(row)
    else {
      seen.add(key)
      unique.push(row)
    }
  }
  if (duplicates.length > 0) {
    notes.push(
      `${duplicates.length} baris buku kas dobel (tanggal, keterangan, jumlah dan saldo sama persis, dari impor yang terulang) tidak dibawa: ${duplicates
        .map((d) => `${d.date} ${d.description.trim()} ${rupiah(toSen(d.amount))}`)
        .join('; ')}.`,
    )
  }

  const unknownSlugs = new Set<string>()
  const ordered = chainOrder(unique)
  const base = Math.min(...unique.map((r) => r.createdAt.getTime()))
  const entries: PlannedCashEntry[] = []
  let running: bigint | null = null
  let opening = 0n
  // Keeps the order within a day: the ledger sorts by date, then by created_at.
  const stamp = () => new Date(base + entries.length)

  for (const row of ordered) {
    const before = previousBalance(row)
    if (running === null) {
      running = before
      opening = before
    } else if (before !== running) {
      const diff = before - running
      notes.push(
        `Saldo buku kas lama loncat pada ${row.date}: saldo sebelumnya ${rupiah(running)}, tapi baris berikutnya mulai dari ${rupiah(before)}. Ditambah transaksi "${adjustmentCategory}" ${rupiah(diff)} supaya saldo tetap sama dengan aplikasi lama. Cek apakah ada transaksi yang belum tercatat.`,
      )
      entries.push({
        date: row.date,
        direction: diff > 0n ? 'in' : 'out',
        amount: fromSen(diff > 0n ? diff : -diff),
        description: `Penyesuaian saldo dari buku kas lama: lanjut dari ${rupiah(before)}, saldo sebelumnya ${rupiah(running)}`,
        category: adjustmentCategory,
        adjustment: true,
        createdAt: stamp(),
      })
      running = before
    }

    const direction = row.type === 'CREDIT' ? 'in' : 'out'
    if (row.type !== 'CREDIT' && row.type !== 'DEBIT') {
      throw new ImportError(
        `Buku kas ${row.date} "${row.description}": jenis "${row.type}" tidak dikenal`,
      )
    }
    let category: string
    if (direction === 'in') {
      category = guessCategoryName(row.description, 'in') ?? otherCategoryName
    } else {
      const slug = row.category ?? 'lain'
      category = outCategories[slug] ?? otherCategoryName
      if (!outCategories[slug]) unknownSlugs.add(slug)
    }
    const amount = toSen(row.amount)
    if (amount <= 0n) {
      throw new ImportError(
        `Buku kas ${row.date} "${row.description}": jumlahnya ${rupiah(amount)}`,
      )
    }
    entries.push({
      date: row.date,
      direction,
      amount: row.amount,
      description: clean(row.description) ?? '-',
      category,
      adjustment: false,
      createdAt: stamp(),
    })
    running += signed(row)
  }
  if (unknownSlugs.size > 0) {
    notes.push(
      `Kategori lama tidak dikenal, masuk ${otherCategoryName}: ${[...unknownSlugs].join(', ')}.`,
    )
  }
  return {
    openingBalance: fromSen(opening),
    closingBalance: fromSen(running ?? 0n),
    entries,
    duplicates: duplicates.length,
  }
}

// ── Settings ──

function planSettings(snapshot: IjtSnapshot): Partial<SettingsPatch> {
  const c = snapshot.company
  if (!c) return {}
  const banks = Array.isArray(c.bankAccounts) ? (c.bankAccounts as Record<string, unknown>[]) : []
  const bank = banks[0] ?? {}
  const text = (...keys: string[]) => {
    for (const key of keys) {
      const value = bank[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
    return ''
  }
  const patch: SettingsPatch = {
    companyAddress: clean(c.address) ?? '',
    companyEmail: clean(c.email) ?? '',
    companyWebsite: clean(c.website) ?? '',
    companyContact: clean(c.phone) ?? '',
    bankName: text('bankName', 'bank'),
    bankAccountName: text('accountHolder', 'account_name'),
    bankAccountNumber: text('accountNumber', 'account_number'),
    npwp: clean(c.npwp) ?? '',
    signerName: clean(c.signatureName) ?? '',
    signerTitle: clean(c.signatureRole) ?? '',
    documentCity: clean(c.city) ?? '',
  }
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v)) as Partial<SettingsPatch>
}

function planSignature(snapshot: IjtSnapshot) {
  const image = snapshot.company?.signatureImage
  const match = image?.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/s)
  if (!match?.[1] || !match[2]) return null
  return { contentType: match[1], bytes: Uint8Array.from(Buffer.from(match[2], 'base64')) }
}

// ── The plan ──

const leftBehindReasons: Record<string, { what: string; why: string }> = {
  products: { what: 'Produk', why: 'data contoh dari seed aplikasi lama' },
  raw_materials: {
    what: 'Bahan baku',
    why: 'isinya data uji; katalog material Fabrikasi sudah terisi profil baja standar',
  },
  tax_invoices: { what: 'Faktur pajak', why: 'ekspor Coretax masuk Fase 2' },
  delivery_orders: { what: 'Surat jalan', why: 'kosong di aplikasi lama' },
  basts: { what: 'BAST', why: 'kosong di aplikasi lama' },
  document_receipts: { what: 'Tanda terima dokumen', why: 'kosong di aplikasi lama' },
  purchase_orders: { what: 'PO vendor', why: 'masuk Fase 2' },
  cost_estimates: { what: 'Estimasi biaya', why: 'kosong di aplikasi lama' },
  leads: { what: 'Leads', why: 'masuk Fase 2' },
  assets: { what: 'Aset & alat', why: 'masuk Fase 3' },
}

export function planIjtImport(snapshot: IjtSnapshot): ImportPlan {
  const notes: string[] = []
  const { customers, dropped: droppedCustomers } = planCustomers(snapshot, notes)
  const { vendors, dropped: droppedVendors } = planVendors(snapshot)
  const customerByKey = new Map(customers.map((c) => [c.key, c]))
  const quotes = planQuotes(snapshot, customerByKey, notes)
  const quoteByKey = new Map(quotes.map((q) => [q.key, q]))
  const invoices = planInvoices(snapshot, customerByKey, quoteByKey, notes)
  const invoiceByKey = new Map(invoices.map((i) => [i.key, i]))

  const linkedQuotes = new Map<string, string>()
  for (const invoice of invoices) {
    if (!invoice.quoteKey || invoice.status === 'cancelled') continue
    const other = linkedQuotes.get(invoice.quoteKey)
    if (other) {
      notes.push(`${invoice.number}: penawarannya sudah dipakai ${other}, jadi tidak ditautkan.`)
      invoice.quoteKey = null
    } else linkedQuotes.set(invoice.quoteKey, invoice.number)
  }

  const signer = clean(snapshot.company?.signatureName)
  const otherSigners = groupBy(
    snapshot.quotations.filter((q) => clean(q.signatureName) && clean(q.signatureName) !== signer),
    (q) => clean(q.signatureName),
  )
  for (const [name, signed] of otherSigners) {
    notes.push(
      `${signed.length} penawaran lama ditandatangani ${name}. Fabrikasi mencetak penanda tangan dari Pengaturan${signer ? ` (${signer})` : ''} di semua dokumen, jadi PDF ulangnya memakai nama itu.`,
    )
  }

  const formats = numberFormats(snapshot, notes)
  const { payments, leftoverReceipts } = planPayments(
    snapshot,
    invoiceByKey,
    formats.find((f) => f.docType === 'receipt'),
    notes,
  )
  if (payments.length > 0) {
    notes.push(
      `${payments.length} pembayaran invoice dicatat aplikasi lama terpisah dari buku kasnya (tanggal dan jumlahnya tidak cocok), jadi masuk ke akun arsip "Arsip pembayaran invoice IJT": status Lunas dan kwitansinya tetap ada, saldo Buku kas dan dashboard tidak ikut berubah. Di tampilan "Semua akun", pembayaran ini tetap terlihat sebagai uang masuk pada tanggalnya.`,
    )
  }
  const cash = planCash(snapshot, notes)

  if (snapshot.expenses.count > 0) {
    const debits = snapshot.cashBook.filter((e) => e.type === 'DEBIT')
    const sameCount = debits.length === snapshot.expenses.count
    const sameTotal = sum(debits.map((e) => toSen(e.amount))) === toSen(snapshot.expenses.total)
    if (!sameCount || !sameTotal) {
      notes.push(
        `Biaya operasional (${snapshot.expenses.count} baris, ${rupiah(toSen(snapshot.expenses.total))}) tidak sama dengan pengeluaran di buku kas. Biaya operasional tidak dibawa; cek manual.`,
      )
    }
  }

  const leftBehind: ImportPlan['leftBehind'] = []
  if (droppedCustomers > 0) {
    leftBehind.push({
      what: 'Customer terhapus',
      count: droppedCustomers,
      why: 'sudah dihapus dan tidak dipakai dokumen mana pun',
    })
  }
  if (droppedVendors > 0) {
    leftBehind.push({
      what: 'Vendor terhapus',
      count: droppedVendors,
      why: 'sudah dihapus di aplikasi lama',
    })
  }
  if (snapshot.expenses.count > 0) {
    leftBehind.push({
      what: 'Biaya operasional',
      count: snapshot.expenses.count,
      why: 'setiap baris sudah ada sebagai pengeluaran di buku kas',
    })
  }
  if (cash.duplicates > 0) {
    leftBehind.push({
      what: 'Baris buku kas dobel',
      count: cash.duplicates,
      why: 'impor yang terulang',
    })
  }
  if (leftoverReceipts > 0) {
    leftBehind.push({
      what: 'Kwitansi',
      count: leftoverReceipts,
      why: 'tidak cocok dengan pembayaran mana pun',
    })
  }
  for (const [table, count] of Object.entries(snapshot.otherTables)) {
    const reason = leftBehindReasons[table]
    if (count > 0 && reason) leftBehind.push({ ...reason, count })
  }

  const realEntries = cash.entries.filter((e) => !e.adjustment)
  return {
    companyName: clean(snapshot.company?.name),
    customers,
    vendors,
    quotes,
    invoices,
    payments,
    cash: {
      accountName: 'Buku kas',
      openingBalance: cash.openingBalance,
      closingBalance: cash.closingBalance,
      entries: cash.entries,
    },
    paymentAccountName: 'Arsip pembayaran invoice IJT',
    settings: planSettings(snapshot),
    numberFormats: formats,
    signature: planSignature(snapshot),
    expected: {
      customers: customers.length,
      vendors: vendors.length,
      quotes: quotes.length,
      quoteTotal: fromSen(sum(snapshot.quotations.map((q) => toSen(q.total)))),
      invoices: invoices.length,
      invoiceTotal: fromSen(sum(snapshot.invoices.map((i) => toSen(i.total)))),
      payments: payments.length,
      paymentTotal: fromSen(sum(snapshot.payments.map((p) => toSen(p.amount)))),
      cashEntries: realEntries.length,
      cashClosing: fromSen(oldAppClosingBalance(snapshot.cashBook)),
    },
    notes,
    leftBehind,
    team: snapshot.users,
  }
}
