import { describe, expect, it } from 'vitest'
import {
  basesFor,
  budgetByCostType,
  type CostLine,
  calculateEstimate,
  hollowWeight,
  pipeWeight,
  plateWeight,
  rebarWeight,
} from '../src/costing'
import { builtinMaterials, starterTemplates } from '../src/material-catalog'

const wf150 = { form: 'length', weightPerUnit: '14', stockLength: '12' } as const
const hollow = { form: 'length', weightPerUnit: '1.93', stockLength: '6' } as const
const plate10 = {
  form: 'sheet',
  weightPerUnit: '78.5',
  sheetWidth: '1.22',
  sheetLength: '2.44',
} as const
const cnp = { form: 'length', weightPerUnit: '6.76', stockLength: '6' } as const

const lines: CostLine[] = [
  // 4 × 6 m × 14 kg/m = 336 kg, +5% waste, Rp 15.000/kg
  {
    section: 'material',
    basis: 'kg',
    ...wf150,
    length: '6',
    qty: '4',
    unitPrice: '15000',
    wastePercent: '5',
  },
  // 12 × 6 m = 72 m, +5% = 75,6 m → 13 bars of 6 m
  {
    section: 'material',
    basis: 'stock',
    ...hollow,
    length: '6',
    qty: '12',
    unitPrice: '120000',
    wastePercent: '5',
  },
  // 4 × 0,3 × 0,3 = 0,36 m², +10% → 1 sheet of 4 × 8 ft
  {
    section: 'material',
    basis: 'stock',
    ...plate10,
    length: '0.3',
    width: '0.3',
    qty: '4',
    unitPrice: '3500000',
    wastePercent: '10',
  },
  // 10 whole bars: 10 × 6 m × 6,76 kg/m
  { section: 'material', basis: 'unit', ...cnp, qty: '10', unitPrice: '400000' },
  {
    section: 'material',
    basis: 'unit',
    form: 'unit',
    qty: '36',
    unitPrice: '250000',
    wastePercent: '5',
  },
  { section: 'consumable', basis: 'percent', form: 'unit', qty: '5', unitPrice: '0' },
  { section: 'labor', basis: 'per_kg', form: 'unit', qty: '1', unitPrice: '4000' },
  { section: 'transport', basis: 'unit', form: 'unit', qty: '1', unitPrice: '1500000' },
]

describe('costing', () => {
  it('works out weight, stock and amount per line', () => {
    const { lines: result } = calculateEstimate(lines, {
      overheadPercent: '10',
      markupPercent: '20',
      roundingStep: 10_000,
    })
    expect(result[0]).toEqual({ weight: '336.000', stockCount: null, amount: '5292000.00' })
    expect(result[1]).toEqual({ weight: '138.960', stockCount: 13, amount: '1560000.00' })
    expect(result[2]).toEqual({ weight: '28.260', stockCount: 1, amount: '3500000.00' })
    expect(result[3]).toEqual({ weight: '405.600', stockCount: null, amount: '4000000.00' })
    expect(result[4]?.amount).toBe('9450000.00')
    // 5% of the material cost, and the labor rate times the total weight.
    expect(result[5]?.amount).toBe('1190100.00')
    expect(result[6]?.amount).toBe('3635280.00')
  })

  it('adds overhead, markup and rounds the selling price up', () => {
    const { totals } = calculateEstimate(lines, {
      overheadPercent: '10',
      markupPercent: '20',
      roundingStep: 10_000,
    })
    expect(totals).toEqual({
      totalWeight: '908.820',
      materialCost: '23802000.00',
      consumableCost: '1190100.00',
      laborCost: '3635280.00',
      subcontractCost: '0.00',
      transportCost: '1500000.00',
      otherCost: '0.00',
      directCost: '30127380.00',
      overhead: '3012738.00',
      hpp: '33140118.00',
      sellingPrice: '39770000.00',
      margin: '6629882.00',
      marginPercent: '16.67',
    })
    expect(budgetByCostType(totals)).toEqual({
      material: '24992100.00',
      labor: '3635280.00',
      subcontract: '0.00',
      other: '1500000.00',
    })
  })

  it('rounds to whole rupiah without a step, and handles an empty estimate', () => {
    const one: CostLine[] = [
      { section: 'other', basis: 'unit', form: 'unit', qty: '3', unitPrice: '333.33' },
    ]
    const { totals } = calculateEstimate(one, {
      overheadPercent: '0',
      markupPercent: '10',
      roundingStep: 0,
    })
    expect(totals.hpp).toBe('999.99')
    expect(totals.sellingPrice).toBe('1100.00')
    const empty = calculateEstimate([], {
      overheadPercent: '10',
      markupPercent: '20',
      roundingStep: 0,
    })
    expect(empty.totals.sellingPrice).toBe('0.00')
    expect(empty.totals.marginPercent).toBe('0.00')
  })

  it('offers by-weight and by-stock only for profiles and plates', () => {
    expect(basesFor('material', 'length')).toEqual(['kg', 'stock', 'unit'])
    expect(basesFor('material', null)).toEqual(['unit'])
    expect(basesFor('labor', null)).toEqual(['unit', 'percent', 'per_kg'])
  })

  it('computes section weights from dimensions', () => {
    expect(pipeWeight(48.3, 3.2)).toBe(3.56)
    expect(hollowWeight(40, 40, 1.6)).toBe(1.93)
    expect(plateWeight(10)).toBe(78.5)
    expect(rebarWeight(10)).toBe(0.617)
  })
})

describe('material catalog', () => {
  it('has unique codes and the profiles the PRD lists', () => {
    const codes = builtinMaterials.map((m) => m.code)
    expect(new Set(codes).size).toBe(codes.length)
    const categories = new Set(builtinMaterials.map((m) => m.category))
    for (const c of [
      'wf',
      'h_beam',
      'unp',
      'cnp',
      'angle',
      'pipe',
      'hollow',
      'plate',
      'rebar',
      'stainless',
    ]) {
      expect(categories).toContain(c)
    }
    expect(builtinMaterials.find((m) => m.code === 'wf-150x75x5x7')?.weightPerUnit).toBe('14')
    expect(builtinMaterials.some((m) => m.name.includes('SS316'))).toBe(true)
  })

  it('gives every profile and plate a weight and a stock size', () => {
    for (const m of builtinMaterials) {
      if (m.form === 'unit') continue
      expect(Number(m.weightPerUnit), m.code).toBeGreaterThan(0)
      if (m.form === 'length') expect(['6', '12'], m.code).toContain(m.stockLength)
      else expect([m.sheetWidth, m.sheetLength], m.code).toEqual(['1.22', '2.44'])
    }
  })

  it('starter templates only use catalog items', () => {
    const codes = new Set(builtinMaterials.map((m) => m.code))
    const kinds = starterTemplates.map((t) => t.kind)
    expect(kinds).toEqual(['canopy', 'railing', 'steel_structure', 'grating'])
    for (const t of starterTemplates) {
      for (const l of t.lines)
        if (l.material) expect(codes, `${t.code}: ${l.material}`).toContain(l.material)
    }
  })
})
