// PO arithmetic, shared by the API and the PO form. Browser-safe.
import Decimal from 'decimal.js'
import { toAmount } from './money'

const D = Decimal.clone({ precision: 40 })

type PricedLine = {
  basis: 'unit' | 'kg'
  qty: string
  weightPerUnit: string | null
  unitPrice: string
}

/** Amount of one line: pieces × price, or pieces × kg per piece × price per kg. */
export function purchaseLineAmount(item: PricedLine) {
  const base = new D(item.qty).times(item.unitPrice)
  return toAmount(item.basis === 'kg' ? base.times(item.weightPerUnit ?? 0) : base)
}

export function purchaseTotals(items: PricedLine[], taxRate: string) {
  const subtotal = items.reduce((sum, i) => sum.plus(purchaseLineAmount(i)), new D(0))
  const tax = subtotal.times(taxRate).dividedBy(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
  return {
    subtotal: toAmount(subtotal),
    tax: toAmount(tax),
    total: toAmount(subtotal.plus(tax)),
  }
}
