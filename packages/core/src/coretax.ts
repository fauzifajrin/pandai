// Faktur pajak keluaran as the XML file Coretax imports (e-Faktur → Pajak Keluaran → Impor
// Data). Browser-safe. The layout follows DJP's TaxInvoice.xsd as used by Odoo's
// l10n_id_efaktur_coretax: one <TaxInvoice> per invoice, one <GoodService> per line.
// Coretax issues the faktur number (NSFP); the app never makes one up.
import Decimal from 'decimal.js'
import type { TaxMode } from './money'

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

/** Coretax takes at most this many faktur in one file. */
export const MAX_FAKTUR_PER_FILE = 1000

export const customerTaxIdKinds = ['npwp', 'nik', 'passport', 'other'] as const
export type CustomerTaxIdKind = (typeof customerTaxIdKinds)[number]

export const customerTaxIdKindLabel: Record<CustomerTaxIdKind, string> = {
  npwp: 'NPWP / NIK terdaftar',
  nik: 'NIK (belum terdaftar di Coretax)',
  passport: 'Paspor',
  other: 'Identitas lain',
}

export const vatCollectors = ['treasurer', 'other'] as const
export type VatCollector = (typeof vatCollectors)[number]

export const vatCollectorLabel: Record<VatCollector, string> = {
  treasurer: 'Instansi pemerintah (bendahara)',
  other: 'BUMN / pemungut PPN lain',
}

export const coretaxItemKinds = ['goods', 'services'] as const
export type CoretaxItemKind = (typeof coretaxItemKinds)[number]

export const coretaxItemKindLabel: Record<CoretaxItemKind, string> = {
  goods: 'Barang (BKP)',
  services: 'Jasa (JKP)',
}

/** Coretax units of measure (the REF sheet of the faktur template, v1.6). */
export const coretaxUnits = {
  'UM.0001': 'Metrik Ton',
  'UM.0003': 'Kilogram',
  'UM.0004': 'Gram',
  'UM.0007': 'Liter',
  'UM.0012': 'Meter Persegi',
  'UM.0013': 'Meter',
  'UM.0014': 'Inches',
  'UM.0015': 'Sentimeter',
  'UM.0017': 'Lusin',
  'UM.0018': 'Unit',
  'UM.0019': 'Set',
  'UM.0020': 'Lembar',
  'UM.0021': 'Piece',
  'UM.0022': 'Boks',
  'UM.0023': 'Tahun',
  'UM.0024': 'Bulan',
  'UM.0025': 'Minggu',
  'UM.0026': 'Hari',
  'UM.0027': 'Jam',
  'UM.0029': 'Persen',
  'UM.0030': 'Kegiatan',
  'UM.0033': 'Lainnya',
  'UM.0034': 'Meter Kubik',
  'UM.0036': 'Drum',
  'UM.0037': 'Karton',
  'UM.0038': 'Kwh',
  'UM.0039': 'Roll',
} as const
export type CoretaxUnit = keyof typeof coretaxUnits

const unitAliases: [CoretaxUnit, string[]][] = [
  ['UM.0001', ['ton', 'tons', 'mt']],
  ['UM.0003', ['kg', 'kgs', 'kilo', 'kilogram']],
  ['UM.0004', ['g', 'gr', 'gram']],
  ['UM.0007', ['l', 'lt', 'ltr', 'liter', 'litre']],
  ['UM.0012', ['m2', 'm²', 'mtr2', 'meter persegi', 'sqm']],
  ['UM.0013', ['m', 'm1', "m'", 'mtr', 'meter', 'lm', 'mr', 'meter lari']],
  ['UM.0014', ['inch', 'inci', 'in', '"']],
  ['UM.0015', ['cm', 'sentimeter', 'centimeter']],
  ['UM.0017', ['lusin', 'dz', 'dozen']],
  ['UM.0018', ['unit', 'unt', 'u']],
  ['UM.0019', ['set', 'sets', 'stel']],
  ['UM.0020', ['lembar', 'lbr', 'lb', 'sheet', 'sht']],
  ['UM.0021', ['pcs', 'pc', 'piece', 'buah', 'bh', 'biji', 'nos', 'no', 'ea', 'each']],
  ['UM.0022', ['box', 'boks', 'dus', 'kotak']],
  ['UM.0023', ['tahun', 'thn', 'th', 'year']],
  ['UM.0024', ['bulan', 'bln', 'month']],
  ['UM.0025', ['minggu', 'mgg', 'week']],
  ['UM.0026', ['hari', 'hr', 'day', 'days']],
  ['UM.0027', ['jam', 'hour', 'hours', 'hrs']],
  ['UM.0029', ['%', 'persen', 'percent']],
  ['UM.0030', ['kegiatan', 'pekerjaan', 'job']],
  ['UM.0034', ['m3', 'm³', 'kubik', 'meter kubik', 'cbm']],
  ['UM.0036', ['drum']],
  ['UM.0037', ['karton', 'carton', 'ctn']],
  ['UM.0038', ['kwh']],
  ['UM.0039', ['roll', 'rol', 'gulung']],
]
const unitByAlias = new Map(unitAliases.flatMap(([code, names]) => names.map((n) => [n, code])))

/**
 * The Coretax unit for a unit as typed on a document ("m'", "Btg", "Ls"). Units Coretax has no
 * code for, like batang, titik or lot, become Lainnya.
 */
export function unitCode(unit: string): CoretaxUnit {
  const key = unit.trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ')
  return unitByAlias.get(key) ?? 'UM.0033'
}

/**
 * The 16-digit NPWP Coretax uses. A 15-digit NPWP (the old format) gets a leading 0, as DJP
 * converts them. Anything else is not an NPWP.
 */
export function normalizeTin(value: string | null | undefined) {
  const digits = (value ?? '').replace(/\D/g, '')
  if (digits.length === 16) return digits
  if (digits.length === 15) return `0${digits}`
  return null
}

/** A NITKU: the 22-digit branch id, or the 6-digit branch suffix after the NPWP. */
export function normalizeNitku(tin: string, value: string | null | undefined) {
  const digits = (value ?? '').replace(/\D/g, '')
  if (digits === '') return `${tin}000000`
  if (digits.length === 6) return `${tin}${digits}`
  if (digits.length === 22 && digits.startsWith(tin)) return digits
  return null
}

/**
 * Kode transaksi. 04 is DPP nilai lain (11/12, PMK 131/2024), the usual one for B2B sales;
 * 01 when PPN is on the full price; 02 and 03 when the buyer collects the PPN itself.
 */
export function trxCode(taxMode: TaxMode, collector: VatCollector | null) {
  if (collector === 'treasurer') return '02'
  if (collector === 'other') return '03'
  return taxMode === 'ppn' ? '01' : '04'
}

export interface CoretaxBuyer {
  name: string
  address: string | null
  email: string | null
  taxIdKind: CustomerTaxIdKind
  /** The NPWP, NIK, passport or other number, per `taxIdKind`. */
  taxId: string | null
  nitku: string | null
  vatCollector: VatCollector | null
}

export interface CoretaxLine {
  description: string
  qty: string
  unit: string
  unitPrice: string
  discount: string
  amount: string
}

export interface CoretaxInvoice {
  number: string
  /** The faktur date: the date typed in with the NSFP, else the invoice date. */
  date: string
  taxMode: TaxMode
  taxRate: string
  /** The invoice's DPP (nilai lain) and PPN: the faktur lines are made to add up to them. */
  taxBase?: string
  tax?: string
  buyer: CoretaxBuyer
  lines: CoretaxLine[]
}

export interface CoretaxSeller {
  npwp: string
  nitku: string
  itemKind: CoretaxItemKind
}

/** Why an invoice (or the whole file) can't go to Coretax yet, in words the owner can act on. */
export function sellerIssues(seller: CoretaxSeller) {
  const tin = normalizeTin(seller.npwp)
  if (!tin) return ['NPWP perusahaan belum diisi atau tidak 15/16 digit (Pengaturan → Profil)']
  if (!normalizeNitku(tin, seller.nitku)) return ['NITKU perusahaan harus 6 atau 22 digit']
  return []
}

export function buyerIssues(buyer: CoretaxBuyer) {
  const issues: string[] = []
  const digits = (buyer.taxId ?? '').replace(/\D/g, '')
  if (buyer.taxIdKind === 'npwp') {
    const tin = normalizeTin(buyer.taxId)
    if (!tin) issues.push('NPWP pelanggan belum diisi atau tidak 15/16 digit')
    else if (!normalizeNitku(tin, buyer.nitku)) issues.push('NITKU pelanggan harus 6 atau 22 digit')
  } else if (buyer.taxIdKind === 'nik') {
    if (digits.length !== 16) issues.push('NIK pelanggan harus 16 digit')
  } else if (!(buyer.taxId ?? '').trim()) {
    issues.push('Nomor identitas pelanggan belum diisi')
  }
  if (!buyer.address?.trim()) issues.push('Alamat pelanggan belum diisi')
  return issues
}

const money = (value: Decimal.Value) => new D(value).toDecimalPlaces(2).toFixed(2)
const qty = (value: Decimal.Value) => new D(value).toDecimalPlaces(3).toFixed()

/**
 * The <GoodService> lines of an invoice (lines with an amount only): DPP, DPP nilai lain and
 * PPN in rupiah and sen. DPP nilai lain (11/12) only when the invoice charged PPN on it; an
 * invoice with PPN on the full price keeps the full price whatever the kode transaksi, so the
 * faktur carries the PPN the customer was billed. When the invoice's own DPP and PPN are known,
 * the lines are made to add up to them exactly.
 */
export function goodServices(invoice: CoretaxInvoice, seller: CoretaxSeller) {
  const lines = invoice.lines.filter((l) => new D(l.amount).gt(0))
  const otherShare = invoice.taxMode === 'ppn_dpp_nilai_lain' ? new D(11).dividedBy(12) : new D(1)
  const exactOther = lines.map((l) => new D(l.amount).times(otherShare))
  const otherTaxBases = invoice.taxBase
    ? allocate(invoice.taxBase, exactOther)
    : exactOther.map((v) => new D(money(v)))
  const exactVat = otherTaxBases.map((v) => v.times(invoice.taxRate).dividedBy(100))
  const vats = invoice.tax ? allocate(invoice.tax, exactVat) : exactVat.map((v) => new D(money(v)))
  return lines.map((line, i) => ({
    Opt: seller.itemKind === 'services' ? 'B' : 'A',
    Code: '000000',
    Name: line.description.replace(/\s+/g, ' ').trim().slice(0, 500),
    Unit: unitCode(line.unit),
    Price: money(line.unitPrice),
    Qty: qty(line.qty),
    TotalDiscount: money(line.discount),
    TaxBase: money(line.amount),
    OtherTaxBase: money(otherTaxBases[i] ?? 0),
    VATRate: new D(invoice.taxRate).toFixed(),
    VAT: money(vats[i] ?? 0),
    STLGRate: '0',
    STLG: '0.00',
  }))
}

/**
 * Rounds each line to the sen, then puts what the invoice's own rounding left over (under a
 * rupiah) on one line, so the lines add up to `total` exactly: the line furthest from a whole
 * rupiah, else the biggest. Lines that came out even stay even.
 */
function allocate(total: Decimal.Value, exact: Decimal[]) {
  const rounded = exact.map((v) => new D(money(v)))
  const diff = new D(total).minus(rounded.reduce((a, v) => a.plus(v), new D(0)))
  if (diff.isZero() || rounded.length === 0) return rounded
  // How far a line is from a whole rupiah: an even line stays even.
  const fraction = (v: Decimal) => v.minus(v.toDecimalPlaces(0)).abs()
  let pick = 0
  exact.forEach((v, i) => {
    const best = exact[pick] as Decimal
    const [f, fb] = [fraction(v), fraction(best)]
    if (f.gt(fb) || (f.eq(fb) && v.gt(best))) pick = i
  })
  rounded[pick] = (rounded[pick] as Decimal).plus(diff)
  return rounded
}

/** The PPN Coretax will record for an invoice: the sum of its lines. */
export function coretaxVat(invoice: CoretaxInvoice, seller: CoretaxSeller) {
  return money(goodServices(invoice, seller).reduce((sum, g) => sum.plus(g.VAT), new D(0)))
}

const xmlEscape = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Control characters other than tab and newline are not allowed in XML 1.0.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

const el = (indent: number, name: string, value: string) =>
  `${' '.repeat(indent)}${value === '' ? `<${name}/>` : `<${name}>${xmlEscape(value)}</${name}>`}`

function buyerFields(buyer: CoretaxBuyer) {
  if (buyer.taxIdKind === 'npwp') {
    const tin = normalizeTin(buyer.taxId) ?? ''
    return {
      BuyerTin: tin,
      BuyerDocument: 'TIN',
      BuyerDocumentNumber: '',
      BuyerIDTKU: normalizeNitku(tin, buyer.nitku) ?? '',
    }
  }
  const document = { nik: 'National ID', passport: 'Passport', other: 'Other ID' }[buyer.taxIdKind]
  const number = buyer.taxIdKind === 'nik' ? (buyer.taxId ?? '').replace(/\D/g, '') : buyer.taxId
  return {
    BuyerTin: '0000000000000000',
    BuyerDocument: document,
    BuyerDocumentNumber: (number ?? '').trim(),
    BuyerIDTKU: '000000',
  }
}

/**
 * The import file for Coretax. Callers check `sellerIssues` and `buyerIssues` first; lines
 * without an amount (notes, free items) are left out because Coretax refuses a zero price.
 */
export function coretaxXml(seller: CoretaxSeller, invoices: CoretaxInvoice[]) {
  const tin = normalizeTin(seller.npwp)
  if (!tin) throw new Error('coretaxXml: seller NPWP is not valid')
  const sellerIdtku = normalizeNitku(tin, seller.nitku)
  if (!sellerIdtku) throw new Error('coretaxXml: seller NITKU is not valid')
  const out = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<TaxInvoiceBulk xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="TaxInvoice.xsd">',
    el(2, 'TIN', tin),
    '  <ListOfTaxInvoice>',
  ]
  for (const invoice of invoices) {
    const buyer = buyerFields(invoice.buyer)
    out.push(
      '    <TaxInvoice>',
      el(6, 'TaxInvoiceDate', invoice.date),
      el(6, 'TaxInvoiceOpt', 'Normal'),
      el(6, 'TrxCode', trxCode(invoice.taxMode, invoice.buyer.vatCollector)),
      el(6, 'AddInfo', ''),
      el(6, 'CustomDoc', ''),
      el(6, 'CustomDocMonthYear', ''),
      el(6, 'RefDesc', invoice.number),
      el(6, 'FacilityStamp', ''),
      el(6, 'SellerIDTKU', sellerIdtku),
      el(6, 'BuyerTin', buyer.BuyerTin),
      el(6, 'BuyerDocument', buyer.BuyerDocument),
      el(6, 'BuyerCountry', 'IDN'),
      el(6, 'BuyerDocumentNumber', buyer.BuyerDocumentNumber),
      el(6, 'BuyerName', invoice.buyer.name.trim()),
      // DJP's own spelling.
      el(6, 'BuyerAdress', (invoice.buyer.address ?? '').replace(/\s+/g, ' ').trim()),
      el(6, 'BuyerEmail', invoice.buyer.email?.trim() ?? ''),
      el(6, 'BuyerIDTKU', buyer.BuyerIDTKU),
      '      <ListOfGoodService>',
    )
    for (const g of goodServices(invoice, seller)) {
      out.push(
        '        <GoodService>',
        ...Object.entries(g).map(([name, value]) => el(10, name, value)),
        '        </GoodService>',
      )
    }
    out.push('      </ListOfGoodService>', '    </TaxInvoice>')
  }
  out.push('  </ListOfTaxInvoice>', '</TaxInvoiceBulk>', '')
  return out.join('\n')
}

/** "2026-11" → the 20th of the next month, the last day to upload that month's faktur. */
export function uploadDeadline(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return `${next}-20`
}

/** The masa pajak to work on today: last month until its deadline on the 20th, then this month. */
export function currentTaxMonth(today: string) {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  if (d > 20) return today.slice(0, 7)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** "2026-11" → "November 2026". */
export const formatTaxMonth = (month: string) =>
  new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  )
