// Rules for the cash book that the web app needs too: default categories,
// labels, guessing a category from a description, and reading an Excel sheet.
// Browser-safe: no database imports.
import Decimal from 'decimal.js'
import { parseDecimalInput } from './money'
import type { CashAccountKind, CashDirection, ProjectCostType } from './schemas'

export const cashDirectionLabel: Record<CashDirection, string> = { in: 'Masuk', out: 'Keluar' }
export const cashAccountKindLabel: Record<CashAccountKind, string> = { cash: 'Kas', bank: 'Bank' }
export const projectCostTypeLabel: Record<ProjectCostType, string> = {
  material: 'Material',
  labor: 'Upah',
  subcontract: 'Subkon',
  other: 'Lain-lain',
}

/** The catch-all category of each direction; imports fall back to it. */
export const otherCategoryName = 'Lain-lain'

/** Categories a new tenant starts with, with words that suggest them in a description. */
export const defaultCashCategories: Record<CashDirection, { name: string; keywords: string[] }[]> =
  {
    in: [
      {
        name: 'Pembayaran pelanggan',
        keywords: ['pembayaran', 'pelunasan', 'dp ', 'uang muka', 'termin', 'invoice', 'tagihan'],
      },
      { name: 'Setoran modal', keywords: ['modal', 'setoran', 'suntikan'] },
      { name: 'Pendapatan lain', keywords: ['bunga', 'jasa giro', 'refund', 'pengembalian'] },
      { name: otherCategoryName, keywords: [] },
    ],
    out: [
      {
        name: 'Material',
        keywords: [
          'material',
          'besi',
          'baja',
          'plat',
          'pipa',
          'hollow',
          'siku',
          'wf ',
          'unp',
          'cnp',
          'stainless',
          'galvalum',
          'spandek',
          'cat ',
          'thinner',
          'kawat las',
          'elektroda',
          'baut',
          'mur',
          'semen',
          'pasir',
          'bondek',
          'dynabolt',
          'gerinda',
          'mata bor',
        ],
      },
      {
        name: 'Upah & gaji',
        keywords: ['gaji', 'upah', 'kasbon', 'lembur', 'borongan', 'tukang', 'thr', 'bonus'],
      },
      {
        name: 'Subkon',
        keywords: ['subkon', 'sub kon', 'galvanis', 'bubut', 'laser', 'cnc', 'sandblast'],
      },
      {
        name: 'Transport & BBM',
        keywords: [
          'bbm',
          'bensin',
          'solar',
          'pertalite',
          'pertamax',
          'transport',
          'ongkir',
          'ongkos kirim',
          'angkut',
          'sewa truk',
          'tol',
          'parkir',
          'ojek',
          'gojek',
          'grab',
          'ekspedisi',
        ],
      },
      { name: 'Sewa alat', keywords: ['sewa', 'crane', 'scaffolding', 'genset', 'forklift'] },
      {
        name: 'Listrik, air & internet',
        keywords: ['listrik', 'pln', 'pdam', 'internet', 'wifi', 'pulsa', 'token', 'telepon'],
      },
      {
        name: 'Konsumsi',
        keywords: ['makan', 'minum', 'konsumsi', 'snack', 'kopi', 'nasi', 'galon'],
      },
      {
        name: 'ATK & administrasi',
        keywords: ['atk', 'fotokopi', 'print', 'materai', 'meterai', 'admin bank', 'administrasi'],
      },
      { name: 'Pajak', keywords: ['pajak', 'pph', 'ppn', 'retribusi'] },
      {
        name: 'Perawatan alat',
        keywords: ['servis', 'service', 'perbaikan', 'maintenance', 'sparepart', 'bengkel', 'oli'],
      },
      { name: otherCategoryName, keywords: [] },
    ],
  }

/**
 * The default category a description suggests, or null. When several match,
 * the word that comes first wins: "Makan siang tukang" is Konsumsi, not Upah.
 */
export function guessCategoryName(description: string, direction: CashDirection) {
  const text = ` ${description.toLowerCase()} `
  let best: { name: string; at: number } | null = null
  for (const category of defaultCashCategories[direction]) {
    for (const keyword of category.keywords) {
      const at = text.indexOf(keyword)
      if (at >= 0 && (!best || at < best.at)) best = { name: category.name, at }
    }
  }
  return best?.name ?? null
}

// ── Reading a sheet ──

export type Cell = string | number | boolean | Date | null

export type ColumnRole = 'date' | 'description' | 'in' | 'out' | 'category' | 'balance'
export type ColumnMap = Partial<Record<ColumnRole, number>>

export interface SheetLayout {
  /** Index of the header row in the sheet. */
  headerRow: number
  headers: string[]
  columns: ColumnMap
  /**
   * Masuk/keluar came from "Debit"/"Kredit" headers, which books use both ways.
   * Defaults to kredit = masuk (like the old IJT books); the user can swap.
   */
  ambiguous: boolean
}

const text = (cell: Cell | undefined) =>
  cell === null || cell === undefined ? '' : cell instanceof Date ? '' : String(cell).trim()

const headerPatterns: [ColumnRole, RegExp][] = [
  ['date', /^(tanggal|tgl\.?|date)\b/],
  ['category', /^(kategori|category|jenis biaya|pos biaya)\b/],
  ['balance', /\b(saldo|balance)\b/],
  ['in', /\b(masuk|pemasukan|penerimaan|income|uang masuk)\b/],
  ['out', /\b(keluar|pengeluaran|expense|uang keluar)\b/],
  ['description', /\b(keterangan|uraian|deskripsi|description|transaksi|rincian|nama)\b/],
]

/** Finds the header row and which column holds what. Null when the sheet doesn't look like a cash book. */
export function detectLayout(rows: Cell[][]): SheetLayout | null {
  const headerRow = rows
    .slice(0, 20)
    .findIndex((row) => row.some((cell) => /^(tanggal|tgl\.?|date)\b/i.test(text(cell))))
  if (headerRow < 0) return null
  const headers = (rows[headerRow] ?? []).map((c) => text(c))
  const columns: ColumnMap = {}
  const taken = new Set<number>()
  const assign = (role: ColumnRole, index: number) => {
    if (columns[role] !== undefined || taken.has(index)) return
    columns[role] = index
    taken.add(index)
  }
  for (const [role, pattern] of headerPatterns) {
    const index = headers.findIndex((h, i) => !taken.has(i) && pattern.test(h.toLowerCase()))
    if (index >= 0) assign(role, index)
  }
  let ambiguous = false
  if (columns.in === undefined || columns.out === undefined) {
    const credit = headers.findIndex((h, i) => !taken.has(i) && /\b(kredit|credit|cr)\b/i.test(h))
    const debit = headers.findIndex((h, i) => !taken.has(i) && /\b(debit|debet|dr)\b/i.test(h))
    if (credit >= 0 && columns.in === undefined) {
      assign('in', credit)
      ambiguous = true
    }
    if (debit >= 0 && columns.out === undefined) {
      assign('out', debit)
      ambiguous = true
    }
  }
  if (columns.date === undefined || (columns.in === undefined && columns.out === undefined)) {
    return null
  }
  return { headerRow, headers, columns, ambiguous }
}

const months: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  peb: 2,
  pebruari: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  ags: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  nopember: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
}

function isoDate(year: number, month: number, day: number) {
  if (year < 100) year += 2000
  const d = new Date(Date.UTC(year, month - 1, day))
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null
  }
  if (year < 1990 || year > 2100) return null
  return d.toISOString().slice(0, 10)
}

/** A cell as YYYY-MM-DD: an Excel date, a serial number, or text such as 05/01/2025 or 5 Jan 2025. */
export function cellDate(cell: Cell | undefined): string | null {
  if (cell instanceof Date) {
    return Number.isNaN(cell.getTime())
      ? null
      : isoDate(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate())
  }
  if (typeof cell === 'number') {
    // Excel's day count from 1899-12-30.
    if (cell < 20000 || cell > 80000) return null
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(cell) * 86_400_000)
    return d.toISOString().slice(0, 10)
  }
  const value = text(cell).toLowerCase()
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const dmy = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/)
  if (dmy) return isoDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]))
  const named = value.match(/^(\d{1,2})[\s-]+([a-z]+)\.?[\s-]+(\d{2}|\d{4})$/)
  const month = named ? months[named[2] ?? ''] : undefined
  return named && month ? isoDate(Number(named[3]), month, Number(named[1])) : null
}

/** A positive amount from a cell, ignoring "Rp" and signs; null when empty or zero. */
export function cellAmount(cell: Cell | undefined): string | null {
  let value: string | null
  if (typeof cell === 'number') {
    value = Number.isFinite(cell) ? new Decimal(cell).abs().toFixed(2) : null
  } else {
    const raw = text(cell)
      .replace(/rp\.?|idr/gi, '')
      .replace(/[\s()+-]/g, '')
    value = raw === '' ? null : parseDecimalInput(raw)
  }
  if (value === null || new Decimal(value).isZero()) return null
  return new Decimal(value).abs().toFixed(2)
}

export interface ParsedCashRow {
  /** Row number as Excel shows it (1-based). */
  line: number
  date: string
  direction: CashDirection
  amount: string
  description: string
  category: string | null
}

export interface ParsedSheet {
  rows: ParsedCashRow[]
  skipped: { line: number; reason: string }[]
  /** A leading balance row such as "Sisa kas 2024", to use as the account's opening balance. */
  openingBalance: { line: number; description: string; amount: string } | null
}

const summaryRow = /^(total|jumlah|sub ?total|saldo akhir|grand total)\b/i

/**
 * Turns sheet rows into transactions. A blank date repeats the date above it,
 * as books often write the date once per day. `swap` exchanges masuk and keluar.
 */
export function parseCashSheet(
  rows: Cell[][],
  layout: SheetLayout,
  { swap = false }: { swap?: boolean } = {},
): ParsedSheet {
  const { columns } = layout
  const cell = (row: Cell[], role: ColumnRole) => {
    const index = columns[role]
    return index === undefined ? null : (row[index] ?? null)
  }
  const result: ParsedSheet = { rows: [], skipped: [], openingBalance: null }
  let lastDate: string | null = null

  rows.forEach((row, index) => {
    if (index <= layout.headerRow) return
    if (row.every((c) => text(c) === '' && !(c instanceof Date) && typeof c !== 'number')) return
    const line = index + 1
    const description = text(cell(row, 'description')).replace(/\s+/g, ' ').slice(0, 300)
    let amountIn = cellAmount(cell(row, 'in'))
    let amountOut = cellAmount(cell(row, 'out'))
    if (swap) [amountIn, amountOut] = [amountOut, amountIn]

    if (!amountIn && !amountOut) {
      const balance = cellAmount(cell(row, 'balance'))
      if (balance && result.rows.length === 0 && !result.openingBalance) {
        result.openingBalance = { line, description: description || 'Saldo awal', amount: balance }
      } else if (description) {
        result.skipped.push({ line, reason: 'Tanpa jumlah masuk atau keluar' })
      }
      return
    }
    if (summaryRow.test(description)) {
      result.skipped.push({ line, reason: 'Baris total' })
      return
    }
    if (amountIn && amountOut) {
      result.skipped.push({ line, reason: 'Masuk dan keluar sama-sama terisi' })
      return
    }

    const rawDate = cell(row, 'date')
    const parsedDate = cellDate(rawDate)
    if (!parsedDate && text(rawDate) !== '') {
      result.skipped.push({ line, reason: `Tanggal "${text(rawDate)}" tidak terbaca` })
      return
    }
    const date = parsedDate ?? lastDate
    if (!date) {
      result.skipped.push({ line, reason: 'Tanpa tanggal' })
      return
    }
    lastDate = date
    const category = text(cell(row, 'category')).slice(0, 60)
    result.rows.push({
      line,
      date,
      direction: amountIn ? 'in' : 'out',
      amount: (amountIn ?? amountOut) as string,
      description: description || 'Tanpa keterangan',
      category: category || null,
    })
  })
  return result
}
