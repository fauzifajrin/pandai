// Money math for quotes and invoices. Browser-safe: no database imports.
// Amounts travel as decimal strings (Postgres numeric), never as JS floats.
import Decimal from 'decimal.js'

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export type DecimalInput = string | number

export interface LineInput {
  qty: DecimalInput
  unitPrice: DecimalInput
  /** Discount per line as an amount, not a percentage. */
  discount?: DecimalInput | null
}

export type TaxMode = 'none' | 'ppn' | 'ppn_dpp_nilai_lain'

export interface TaxConfig {
  mode: TaxMode
  /** PPN rate in percent, from the tenant's settings (12 since 2025). */
  rate: DecimalInput
}

export interface Totals {
  /** Sum of qty × price before discounts. */
  gross: string
  discount: string
  /** Selling price after discounts: the DPP (dasar pengenaan pajak). */
  subtotal: string
  /** Base the PPN is charged on: subtotal, or 11/12 of it for DPP nilai lain. */
  taxBase: string
  tax: string
  total: string
}

/** DPP nilai lain for non-luxury goods and services (PMK 131/2024). */
const DPP_NILAI_LAIN = new D(11).dividedBy(12)

/** Rounds to whole sen (2 decimals), half up. */
export const toAmount = (value: Decimal.Value) => new D(value).toDecimalPlaces(2).toFixed(2)

/** Whole rupiah, half up: how PPN and DPP nilai lain are shown on documents. */
const toRupiah = (value: Decimal.Value) => new D(value).toDecimalPlaces(0).toFixed(2)

export function lineAmount(line: LineInput) {
  return toAmount(
    new D(line.qty)
      .times(line.unitPrice)
      .toDecimalPlaces(2)
      .minus(line.discount || 0),
  )
}

/** Totals for a document. The subtotal is the sum of the printed line amounts. */
export function calculateTotals(lines: LineInput[], tax: TaxConfig): Totals {
  let gross = new D(0)
  let discount = new D(0)
  let subtotal = new D(0)
  for (const line of lines) {
    gross = gross.plus(new D(line.qty).times(line.unitPrice).toDecimalPlaces(2))
    discount = discount.plus(line.discount || 0)
    subtotal = subtotal.plus(lineAmount(line))
  }

  let taxBase = new D(0)
  if (tax.mode === 'ppn') taxBase = subtotal
  if (tax.mode === 'ppn_dpp_nilai_lain') taxBase = new D(toRupiah(subtotal.times(DPP_NILAI_LAIN)))
  const taxAmount =
    tax.mode === 'none' ? new D(0) : new D(toRupiah(taxBase.times(tax.rate).dividedBy(100)))

  return {
    gross: toAmount(gross),
    discount: toAmount(discount),
    subtotal: toAmount(subtotal),
    taxBase: toAmount(taxBase),
    tax: toAmount(taxAmount),
    total: toAmount(subtotal.plus(taxAmount)),
  }
}

/**
 * Reads a number typed the Indonesian way: "1.250.000", "2,5", "Rp 84.000",
 * "Rp 84.000,-". A single dot followed by other than three digits is a decimal
 * point ("2.5"). The US way is read too when it can't mean anything else:
 * "1,250,000" (several comma groups) or "1,250,000.00" (comma groups, then a dot).
 * Returns a plain decimal string, or null when it isn't a number.
 */
export function parseDecimalInput(value: DecimalInput): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? new D(value).toFixed() : null
  let s = value
    .replace(/rp\.?|idr/i, '')
    .replace(/\s/g, '')
    // "84.000,-" (or "84.000," once a sheet cell lost its dash): no sen.
    .replace(/(\d)(?:[,.][-–—]?|[-–—])$/, '$1')
  if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s) || /^-?\d{1,3}(,\d{3}){2,}$/.test(s)) {
    s = s.replace(/,/g, '')
  } else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  return new D(s).toFixed()
}

export const isPositive = (value: DecimalInput) => new D(value).gt(0)
export const isNegative = (value: DecimalInput) => new D(value).isNegative()
export const exceeds = (a: DecimalInput, b: DecimalInput) => new D(a).gt(b)

const rupiah = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })
const quantity = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 })

/** "Rp 1.234.567". Sen are rounded half up for display only. */
export function formatRupiah(value: DecimalInput) {
  const rounded = new D(value).toDecimalPlaces(0)
  const sign = rounded.isNegative() ? '-' : ''
  return `${sign}Rp ${rupiah.format(rounded.abs().toNumber())}`
}

const decimalInput = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 })

/** Shows a decimal the way people type it back in: "1.250.000", "2,5". */
export const formatDecimalInput = (value: DecimalInput) =>
  decimalInput.format(new D(value).toNumber())

/** "1.250" or "2,5" */
export const formatQty = (value: DecimalInput) => quantity.format(new D(value).toNumber())

/** Sum of decimals, exact. */
export const sumDecimals = (values: DecimalInput[]) =>
  values.reduce<Decimal>((sum, v) => sum.plus(v), new D(0)).toFixed()

export const isEqual = (a: DecimalInput, b: DecimalInput) => new D(a).eq(b)

/**
 * Splits a total by percentages, in whole rupiah. When the percentages add up
 * to 100 the last share takes the rounding remainder, so the shares add up to
 * the total exactly.
 */
export function splitByPercent(total: DecimalInput, percents: DecimalInput[]) {
  const shares = percents.map((p) => new D(toRupiah(new D(total).times(p).dividedBy(100))))
  if (shares.length > 0 && new D(sumDecimals(percents)).eq(100)) {
    const others = shares.slice(0, -1).reduce((sum, s) => sum.plus(s), new D(0))
    shares[shares.length - 1] = new D(total).minus(others)
  }
  return shares.map(toAmount)
}
