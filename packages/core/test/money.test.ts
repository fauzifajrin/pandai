import { describe, expect, it } from 'vitest'
import { calculateTotals, formatRupiah, lineAmount } from '../src/money'

describe('money', () => {
  it('avoids float drift', () => {
    expect(lineAmount({ qty: '0.1', unitPrice: '0.2' })).toBe('0.02')
    expect(lineAmount({ qty: 3, unitPrice: '33333.335' })).toBe('100000.01')
  })

  it('calculates totals with discount and tax', () => {
    const totals = calculateTotals(
      [
        { qty: 12, unitPrice: '1250000' },
        { qty: '2.5', unitPrice: '84000', discount: '10000' },
      ],
      11,
    )
    expect(totals).toEqual({
      subtotal: '15210000.00',
      discount: '10000.00',
      taxBase: '15200000.00',
      tax: '1672000.00',
      total: '16872000.00',
    })
  })

  it('rounds tax half up to sen', () => {
    expect(calculateTotals([{ qty: 1, unitPrice: '100.05' }], 11).tax).toBe('11.01')
  })

  it('formats rupiah', () => {
    expect(formatRupiah('185592000')).toBe('Rp 185.592.000')
    expect(formatRupiah('-61050000.4')).toBe('-Rp 61.050.000')
  })
})
