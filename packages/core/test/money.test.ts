import { describe, expect, it } from 'vitest'
import {
  calculateTotals,
  formatQty,
  formatRupiah,
  lineAmount,
  parseDecimalInput,
} from '../src/money'

const lines = [
  { qty: 12, unitPrice: '1250000' },
  { qty: '2.5', unitPrice: '84000', discount: '10000' },
]

describe('money', () => {
  it('avoids float drift', () => {
    expect(lineAmount({ qty: '0.1', unitPrice: '0.2' })).toBe('0.02')
    expect(lineAmount({ qty: 3, unitPrice: '33333.335' })).toBe('100000.01')
  })

  it('charges PPN 12% on DPP nilai lain 11/12 (effectively 11%)', () => {
    expect(calculateTotals(lines, { mode: 'ppn_dpp_nilai_lain', rate: 12 })).toEqual({
      gross: '15210000.00',
      discount: '10000.00',
      subtotal: '15200000.00',
      taxBase: '13933333.00',
      tax: '1672000.00',
      total: '16872000.00',
    })
  })

  it('charges PPN 12% on the full price', () => {
    const totals = calculateTotals(lines, { mode: 'ppn', rate: 12 })
    expect(totals).toMatchObject({
      taxBase: '15200000.00',
      tax: '1824000.00',
      total: '17024000.00',
    })
  })

  it('charges no tax for a non-PKP seller', () => {
    const totals = calculateTotals(lines, { mode: 'none', rate: 12 })
    expect(totals).toMatchObject({ taxBase: '0.00', tax: '0.00', total: '15200000.00' })
  })

  it('rounds DPP nilai lain and PPN to whole rupiah, half up', () => {
    const totals = calculateTotals([{ qty: 1, unitPrice: '1000001' }], {
      mode: 'ppn_dpp_nilai_lain',
      rate: 12,
    })
    expect(totals).toMatchObject({ taxBase: '916668.00', tax: '110000.00' })
  })

  it('reads numbers typed the Indonesian way', () => {
    expect(parseDecimalInput('1.250.000')).toBe('1250000')
    expect(parseDecimalInput('Rp 84.000')).toBe('84000')
    expect(parseDecimalInput('2,5')).toBe('2.5')
    expect(parseDecimalInput('2.5')).toBe('2.5')
    expect(parseDecimalInput('1.250,75')).toBe('1250.75')
    expect(parseDecimalInput(12)).toBe('12')
    expect(parseDecimalInput('')).toBeNull()
    expect(parseDecimalInput('dua')).toBeNull()
  })

  it('reads "Rp 84.000,-" and unambiguous US-style numbers', () => {
    expect(parseDecimalInput('Rp 84.000,-')).toBe('84000')
    expect(parseDecimalInput('Rp84.000')).toBe('84000')
    expect(parseDecimalInput('Rp. 1.250.000,-')).toBe('1250000')
    expect(parseDecimalInput('1.250.000,')).toBe('1250000')
    expect(parseDecimalInput('1,250,000')).toBe('1250000')
    expect(parseDecimalInput('1,250,000.00')).toBe('1250000')
    expect(parseDecimalInput('1,250.50')).toBe('1250.5')
    expect(parseDecimalInput('-1,250,000.75')).toBe('-1250000.75')
    // Still the Indonesian reading when it could be either.
    expect(parseDecimalInput('1,25')).toBe('1.25')
    expect(parseDecimalInput('1,250')).toBe('1.25')
    expect(parseDecimalInput('1.250')).toBe('1250')
    expect(parseDecimalInput('1.250.000,50')).toBe('1250000.5')
    expect(parseDecimalInput('-5')).toBe('-5')
    expect(parseDecimalInput('1,2,3')).toBeNull()
  })

  it('formats rupiah and quantities', () => {
    expect(formatRupiah('185592000')).toBe('Rp 185.592.000')
    expect(formatRupiah('-61050000.4')).toBe('-Rp 61.050.000')
    expect(formatQty('2.500')).toBe('2,5')
    expect(formatQty('1250')).toBe('1.250')
  })
})
