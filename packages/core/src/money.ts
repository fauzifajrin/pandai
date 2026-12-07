// Money math for quotes and invoices. Browser-safe: no database imports.
// Amounts travel as decimal strings (Postgres numeric), never as JS floats.
import Decimal from 'decimal.js'

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export type DecimalInput = string | number

export interface LineInput {
  qty: DecimalInput
  unitPrice: DecimalInput
  /** Discount per line as an amount, not a percentage. */
  discount?: DecimalInput
}

export interface Totals {
  subtotal: string
  discount: string
  taxBase: string
  tax: string
  total: string
}

/** Rounds to whole sen (2 decimals), half up. */
export const toAmount = (value: Decimal.Value) => new D(value).toDecimalPlaces(2).toFixed(2)

export function lineAmount(line: LineInput) {
  return toAmount(new D(line.qty).times(line.unitPrice).minus(line.discount ?? 0))
}

/**
 * Totals for a document. `taxRatePercent` comes from the tenant's dated tax
 * configuration, never hard-coded here.
 */
export function calculateTotals(lines: LineInput[], taxRatePercent: DecimalInput): Totals {
  let gross = new D(0)
  let discount = new D(0)
  for (const line of lines) {
    gross = gross.plus(new D(line.qty).times(line.unitPrice))
    discount = discount.plus(line.discount ?? 0)
  }
  const taxBase = gross.minus(discount)
  const tax = taxBase.times(taxRatePercent).dividedBy(100).toDecimalPlaces(2)
  return {
    subtotal: toAmount(gross),
    discount: toAmount(discount),
    taxBase: toAmount(taxBase),
    tax: toAmount(tax),
    total: toAmount(taxBase.plus(tax)),
  }
}

const rupiah = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

/** "Rp 1.234.567". Sen are rounded half up for display only. */
export function formatRupiah(value: DecimalInput) {
  const rounded = new D(value).toDecimalPlaces(0)
  const sign = rounded.isNegative() ? '-' : ''
  return `${sign}Rp ${rupiah.format(rounded.abs().toNumber())}`
}
