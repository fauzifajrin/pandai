// Invoice rules shared by the API and the web app. Browser-safe: no database imports.
import Decimal from 'decimal.js'
import { formatRupiah } from './money'

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export const invoiceKinds = ['term', 'retention', 'regular'] as const
export type InvoiceKind = (typeof invoiceKinds)[number]

export const invoiceStatuses = ['draft', 'sent', 'partial', 'paid', 'cancelled'] as const
export type InvoiceStatus = (typeof invoiceStatuses)[number]

/** Stored status plus `overdue`, which is worked out from the due date. */
export type InvoiceDisplayStatus = InvoiceStatus | 'overdue'

export const invoiceStatusLabel: Record<InvoiceDisplayStatus, string> = {
  draft: 'Draft',
  sent: 'Terkirim',
  partial: 'Sebagian',
  paid: 'Lunas',
  cancelled: 'Batal',
  overdue: 'Jatuh tempo',
}

export const invoiceKindLabel: Record<InvoiceKind, string> = {
  term: 'Termin',
  retention: 'Retensi',
  regular: 'Biasa',
}

/** Invoices still waiting for money. */
export const openStatuses: readonly InvoiceStatus[] = ['sent', 'partial']

const dayMs = 24 * 60 * 60 * 1000
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / dayMs

/** Days past the due date; 0 or less when not yet due. */
export const daysOverdue = (dueDate: string, today: string) => dayNumber(today) - dayNumber(dueDate)

export function displayInvoiceStatus(
  invoice: { status: InvoiceStatus; dueDate: string },
  today: string,
): InvoiceDisplayStatus {
  if (openStatuses.includes(invoice.status) && daysOverdue(invoice.dueDate, today) > 0) {
    return 'overdue'
  }
  return invoice.status
}

// ── Aging (FR-INV-7) ──

export const agingBuckets = ['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus'] as const
export type AgingBucket = (typeof agingBuckets)[number]

export const agingBucketLabel: Record<AgingBucket, string> = {
  current: 'Belum jatuh tempo',
  d1_30: '0–30 hari',
  d31_60: '31–60 hari',
  d61_90: '61–90 hari',
  d90_plus: '> 90 hari',
}

/** Which aging column an open invoice falls in, by days past its due date. */
export function agingBucket(dueDate: string, today: string): AgingBucket {
  const days = daysOverdue(dueDate, today)
  if (days <= 0) return 'current'
  if (days <= 30) return 'd1_30'
  if (days <= 60) return 'd31_60'
  if (days <= 90) return 'd61_90'
  return 'd90_plus'
}

// ── Money ──

/** Whole rupiah, half up. */
const rupiah = (value: Decimal.Value) => new D(value).toDecimalPlaces(0).toFixed(2)

/** Retention held back from a termin invoice: a percent of the subtotal (before PPN). */
export const retentionAmount = (subtotal: Decimal.Value, percent: Decimal.Value) =>
  rupiah(new D(subtotal).times(percent).dividedBy(100))

/** Balance still owed on an invoice. */
export const outstanding = (invoice: { amountDue: string; paidAmount: string }) =>
  new D(invoice.amountDue).minus(invoice.paidAmount).toFixed(2)

export const withholdingKinds = ['none', 'pph23', 'pph4_2'] as const
export type WithholdingKind = (typeof withholdingKinds)[number]

export const withholdingLabel: Record<WithholdingKind, string> = {
  none: 'Tidak ada',
  pph23: 'PPh 23',
  pph4_2: 'PPh final 4(2)',
}

export const constructionQualifications = ['small', 'medium_large', 'uncertified'] as const
export type ConstructionQualification = (typeof constructionQualifications)[number]

export const constructionQualificationLabel: Record<ConstructionQualification, string> = {
  small: 'Kualifikasi kecil / SKK perorangan',
  medium_large: 'Kualifikasi menengah atau besar',
  uncertified: 'Tidak punya SBU/SKK',
}

/** `tax_rates` code for a withholding, or null when the tenant hasn't set its qualification. */
export function withholdingRateCode(
  kind: WithholdingKind,
  qualification: ConstructionQualification | null,
) {
  if (kind === 'pph23') return 'pph23'
  if (kind === 'pph4_2') return qualification ? `pph4_2_${qualification}` : null
  return null
}

/**
 * Part of a settled amount the customer withholds tax on: the share before
 * PPN, so the same proportion as subtotal to total.
 */
export function withholdingBase(
  settled: Decimal.Value,
  invoice: { subtotal: string; total: string },
) {
  if (new D(invoice.total).lte(0)) return rupiah(settled)
  return rupiah(new D(settled).times(invoice.subtotal).dividedBy(invoice.total))
}

export const withholdingAmount = (base: Decimal.Value, rate: Decimal.Value) =>
  rupiah(new D(base).times(rate).dividedBy(100))

// ── Kwitansi ──

/**
 * A kwitansi for more than Rp5.000.000 needs a Rp10.000 meterai
 * (UU 10/2020 pasal 3). Affixing it is manual for now.
 */
export const eMeteraiThreshold = '5000000'
export const needsEMeterai = (amount: Decimal.Value) => new D(amount).gt(eMeteraiThreshold)

const units = [
  '',
  'satu',
  'dua',
  'tiga',
  'empat',
  'lima',
  'enam',
  'tujuh',
  'delapan',
  'sembilan',
  'sepuluh',
  'sebelas',
]

function below1000(n: number): string {
  if (n < 12) return units[n] ?? ''
  if (n < 20) return `${units[n - 10]} belas`
  if (n < 100) {
    const rest = n % 10
    return `${units[Math.floor(n / 10)]} puluh${rest ? ` ${units[rest]}` : ''}`
  }
  const rest = n % 100
  const hundreds = Math.floor(n / 100)
  const head = hundreds === 1 ? 'seratus' : `${units[hundreds]} ratus`
  return rest ? `${head} ${below1000(rest)}` : head
}

const scales = ['', 'ribu', 'juta', 'miliar', 'triliun']

/**
 * Amount in Indonesian words, for the kwitansi: 1250000 → "Satu juta dua ratus
 * lima puluh ribu rupiah". Whole rupiah; sen are rounded.
 */
export function terbilang(value: Decimal.Value) {
  let n = new D(value).abs().toDecimalPlaces(0)
  if (n.isZero()) return 'Nol rupiah'
  const groups: number[] = []
  while (n.gt(0)) {
    groups.push(n.mod(1000).toNumber())
    n = n.dividedToIntegerBy(1000)
  }
  if (groups.length > scales.length) throw new Error('terbilang: amount too large')
  const words = groups
    .map((group, i) => {
      if (group === 0) return ''
      if (i === 1 && group === 1) return 'seribu'
      return [below1000(group), scales[i]].filter(Boolean).join(' ')
    })
    .reverse()
    .filter(Boolean)
    .join(' ')
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} rupiah`
}

const enOnes = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
]
const enTens = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
]
const enScales = ['', 'thousand', 'million', 'billion', 'trillion']

function enBelow1000(n: number): string {
  if (n < 20) return enOnes[n] ?? ''
  if (n < 100) {
    const rest = n % 10
    return `${enTens[Math.floor(n / 10)]}${rest ? `-${enOnes[rest]}` : ''}`
  }
  const rest = n % 100
  const head = `${enOnes[Math.floor(n / 100)]} hundred`
  return rest ? `${head} ${enBelow1000(rest)}` : head
}

/**
 * Amount in English words, for documents in English: 1250000 → "One million
 * two hundred fifty thousand rupiah". Whole rupiah; sen are rounded.
 */
export function amountInWords(value: Decimal.Value) {
  let n = new D(value).abs().toDecimalPlaces(0)
  if (n.isZero()) return 'Zero rupiah'
  const groups: number[] = []
  while (n.gt(0)) {
    groups.push(n.mod(1000).toNumber())
    n = n.dividedToIntegerBy(1000)
  }
  if (groups.length > enScales.length) throw new Error('amountInWords: amount too large')
  const words = groups
    .map((group, i) =>
      group === 0 ? '' : [enBelow1000(group), enScales[i]].filter(Boolean).join(' '),
    )
    .reverse()
    .filter(Boolean)
    .join(' ')
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} rupiah`
}

// ── WhatsApp ──

/** "0812-3456-789" → "62812345678" for wa.me links, or null when it isn't a phone number. */
export function waPhone(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length < 8) return null
  if (digits.startsWith('62')) return digits
  if (digits.startsWith('0')) return `62${digits.slice(1)}`
  if (digits.startsWith('8')) return `62${digits}`
  return digits
}

const longDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
export const formatLongDate = (date: string) => longDate.format(new Date(`${date}T00:00:00Z`))

/** Reminder text a tenant sends a customer on WhatsApp (FR-INV-6). */
export function invoiceReminderText(p: {
  customerName: string
  attention?: string | null
  number: string
  subject: string
  balance: string
  dueDate: string
  today: string
  companyName: string
  bank?: { name: string; accountNumber: string; accountName: string } | null
}) {
  const days = daysOverdue(p.dueDate, p.today)
  const when =
    days > 0
      ? `telah jatuh tempo pada ${formatLongDate(p.dueDate)}`
      : days === 0
        ? 'jatuh tempo hari ini'
        : `akan jatuh tempo pada ${formatLongDate(p.dueDate)}`
  const lines = [
    `Yth. ${p.attention || p.customerName},`,
    '',
    `Kami ingin mengingatkan invoice ${p.number} (${p.subject}) dengan sisa tagihan ${formatRupiah(p.balance)} yang ${when}.`,
  ]
  if (p.bank?.accountNumber) {
    lines.push(
      '',
      `Pembayaran dapat ditransfer ke ${p.bank.name} ${p.bank.accountNumber} a.n. ${p.bank.accountName}.`,
    )
  }
  lines.push(
    '',
    'Mohon abaikan pesan ini bila pembayaran sudah dilakukan. Terima kasih.',
    '',
    p.companyName,
  )
  return lines.join('\n')
}

export const waLink = (phone: string | null, text: string) =>
  `https://wa.me/${phone ?? ''}?text=${encodeURIComponent(text)}`
