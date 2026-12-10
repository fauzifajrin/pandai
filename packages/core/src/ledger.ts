// Account codes for the journal export to accounting software (Jurnal, Accurate,
// Zahir). Defaults follow the numbering of a common Indonesian SME chart of
// accounts; every code can be changed to match the tenant's own chart.
// Browser-safe: the export page shows the defaults.

export const ledgerKeys = [
  'receivable',
  'retentionReceivable',
  'pph23',
  'outputVat',
  'revenue',
  'pph42',
  'otherExpense',
  'otherIncome',
] as const
export type LedgerKey = (typeof ledgerKeys)[number]

export const ledgerAccounts: Record<LedgerKey, { name: string; code: string; hint: string }> = {
  receivable: {
    name: 'Piutang usaha',
    code: '1-10100',
    hint: 'Tagihan invoice yang belum dibayar',
  },
  retentionReceivable: {
    name: 'Piutang retensi',
    code: '1-10102',
    hint: 'Retensi yang ditahan sampai masa pemeliharaan selesai',
  },
  pph23: {
    name: 'PPh 23 dibayar di muka',
    code: '1-10502',
    hint: 'PPh 23 yang dipotong pelanggan saat membayar',
  },
  outputVat: { name: 'PPN keluaran', code: '2-20500', hint: 'PPN di invoice' },
  revenue: { name: 'Pendapatan usaha', code: '4-40000', hint: 'Nilai invoice sebelum PPN' },
  pph42: {
    name: 'Beban PPh final 4(2)',
    code: '6-60800',
    hint: 'PPh final jasa konstruksi yang dipotong pelanggan',
  },
  otherExpense: {
    name: 'Beban lain-lain',
    code: '6-69999',
    hint: 'Kategori pengeluaran yang belum diberi kode',
  },
  otherIncome: {
    name: 'Pendapatan lain-lain',
    code: '7-79999',
    hint: 'Kategori pemasukan yang belum diberi kode',
  },
}

/** Codes for the cash categories every tenant starts with, keyed `direction:name`. */
const categoryDefaults: Record<string, string> = {
  'in:Pembayaran pelanggan': '1-10100',
  'in:Setoran modal': '3-30100',
  'in:Pendapatan lain': '7-70000',
  'out:Material': '5-50100',
  'out:Upah & gaji': '5-50200',
  'out:Subkon': '5-50300',
  'out:Sewa alat': '5-50400',
  'out:Transport & BBM': '6-60100',
  'out:Listrik, air & internet': '6-60200',
  'out:Konsumsi': '6-60300',
  'out:ATK & administrasi': '6-60400',
  'out:Pajak': '6-60500',
  'out:Perawatan alat': '6-60600',
}

/** A starting category's usual account; null for one the tenant added. */
export const defaultCategoryCode = (direction: 'in' | 'out', name: string): string | null =>
  categoryDefaults[`${direction}:${name}`] ?? null

/** "Lain-lain" goes to the catch-all account without a warning; it's meant to. */
export const isCatchAllCategory = (name: string) => name === 'Lain-lain'

/**
 * Codes for cash and bank accounts in their order: the first cash account
 * 1-10001, the first bank 1-10002, the rest 1-10003 onwards.
 */
export function defaultCashAccountCodes(accounts: { id: string; kind: 'cash' | 'bank' }[]) {
  const codes = new Map<string, string>()
  const firstCash = accounts.find((a) => a.kind === 'cash')
  const firstBank = accounts.find((a) => a.kind === 'bank')
  if (firstCash) codes.set(firstCash.id, '1-10001')
  if (firstBank) codes.set(firstBank.id, '1-10002')
  let next = 3
  for (const a of accounts) {
    if (codes.has(a.id)) continue
    codes.set(a.id, `1-${10000 + next}`)
    next++
  }
  return codes
}

export type JournalSource = 'invoice' | 'payment' | 'cash' | 'transfer'

export const journalSourceLabel: Record<JournalSource, string> = {
  invoice: 'Invoice',
  payment: 'Pembayaran',
  cash: 'Kas',
  transfer: 'Transfer',
}

export interface JournalLine {
  code: string
  name: string
  debit: string
  credit: string
}

export interface JournalEntry {
  date: string
  /** Stable across exports, so a re-import can be spotted as a duplicate. */
  ref: string
  description: string
  source: JournalSource
  contact: string | null
  project: string | null
  lines: JournalLine[]
}

/** Account codes: letters, digits, dots, dashes; up to 30 characters. */
export const accountCodePattern = /^[\w.\-/ ]{1,30}$/
