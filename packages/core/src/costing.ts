// HPP estimate math and labels. Browser-safe: the form shows the same numbers the server saves.
import Decimal from 'decimal.js'
import { type DecimalInput, toAmount } from './money'

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export const materialCategories = [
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
  'consumable',
  'other',
] as const
export type MaterialCategory = (typeof materialCategories)[number]

export const materialCategoryLabel: Record<MaterialCategory, string> = {
  wf: 'WF',
  h_beam: 'H-beam',
  unp: 'UNP',
  cnp: 'CNP (kanal C)',
  angle: 'Siku',
  pipe: 'Pipa',
  hollow: 'Hollow',
  plate: 'Plat',
  rebar: 'Besi beton',
  stainless: 'Stainless',
  consumable: 'Consumable',
  other: 'Lain-lain',
}

export const materialForms = ['length', 'sheet', 'unit'] as const
export type MaterialForm = (typeof materialForms)[number]

export const materialFormLabel: Record<MaterialForm, string> = {
  length: 'Batang (kg/m)',
  sheet: 'Lembar (kg/m²)',
  unit: 'Satuan',
}

export const priceBases = ['kg', 'stock', 'unit'] as const
export type PriceBasis = (typeof priceBases)[number]

export const jobKinds = ['canopy', 'railing', 'steel_structure', 'grating', 'other'] as const
export type JobKind = (typeof jobKinds)[number]

export const jobKindLabel: Record<JobKind, string> = {
  canopy: 'Kanopi',
  railing: 'Railing',
  steel_structure: 'Konstruksi baja',
  grating: 'Grating',
  other: 'Lainnya',
}

export const costSections = [
  'material',
  'consumable',
  'labor',
  'subcontract',
  'transport',
  'other',
] as const
export type CostSection = (typeof costSections)[number]

export const costSectionLabel: Record<CostSection, string> = {
  material: 'Material',
  consumable: 'Consumable',
  labor: 'Upah',
  subcontract: 'Subkon',
  transport: 'Transport & alat berat',
  other: 'Lain-lain',
}

export const lineBases = ['kg', 'stock', 'unit', 'percent', 'per_kg'] as const
export type LineBasis = (typeof lineBases)[number]

export const lineBasisLabel: Record<LineBasis, string> = {
  kg: 'Per kg',
  stock: 'Per batang/lembar',
  unit: 'Per satuan',
  percent: '% dari material',
  per_kg: 'Per kg berat total',
}

/** Sections priced from the labor and service rate catalog. */
export const rateSections = [
  'labor',
  'subcontract',
  'transport',
] as const satisfies readonly CostSection[]
export type RateSection = (typeof rateSections)[number]

/** How a catalog rate is charged: per counted unit, or per kg of the job's material. */
export const rateBases = ['unit', 'per_kg'] as const satisfies readonly LineBasis[]
export type RateBasis = (typeof rateBases)[number]

/** Bases a line can use: by-weight and by-stock need a profile or plate. */
export function basesFor(section: CostSection, form: MaterialForm | null): LineBasis[] {
  const priced: LineBasis[] =
    form === 'length' || form === 'sheet' ? ['kg', 'stock', 'unit'] : ['unit']
  return section === 'material' ? priced : [...priced, 'percent', 'per_kg']
}

/** Price basis a material's price is per, shown next to its price. */
export function priceUnitLabel(m: { priceBasis: PriceBasis; form: MaterialForm; unit: string }) {
  if (m.priceBasis === 'kg') return 'kg'
  if (m.priceBasis === 'stock') return m.form === 'sheet' ? 'lembar' : 'batang'
  return m.unit
}

/** Weight per metre of a round pipe from its outside diameter and wall, in mm. */
export const pipeWeight = (diameter: number, wall: number, density = 7.85) =>
  round2((Math.PI * (diameter - wall) * wall * density) / 1000)

/** Weight per metre of a rectangular hollow section, corners taken as square. */
export const hollowWeight = (width: number, height: number, wall: number, density = 7.85) =>
  round2(((2 * wall * (width + height) - 4 * wall * wall) * density) / 1000)

/** Weight per m² of a plate `thickness` mm thick. */
export const plateWeight = (thickness: number, density = 7.85) => round2(thickness * density)

/** Weight per metre of a round bar (besi beton) of diameter `d` mm. */
export const rebarWeight = (d: number) => round3(0.006165 * d * d)

const round2 = (n: number) => Math.round(n * 100) / 100
const round3 = (n: number) => Math.round(n * 1000) / 1000

/** A line as the math needs it. Geometry comes from the material. */
export interface CostLine {
  section: CostSection
  basis: LineBasis
  form: MaterialForm
  /** kg per m (length) or per m² (sheet). */
  weightPerUnit?: DecimalInput | null
  stockLength?: DecimalInput | null
  sheetWidth?: DecimalInput | null
  sheetLength?: DecimalInput | null
  /** Per piece, in m. */
  length?: DecimalInput | null
  width?: DecimalInput | null
  qty: DecimalInput
  unitPrice: DecimalInput
  wastePercent?: DecimalInput | null
}

export interface LineResult {
  /** Net weight in kg, before waste. */
  weight: string
  /** Bars or sheets to buy, for `stock`. */
  stockCount: number | null
  amount: string
}

export interface CostSettings {
  overheadPercent: DecimalInput
  markupPercent: DecimalInput
  roundingStep: number
}

export interface CostTotals {
  totalWeight: string
  materialCost: string
  consumableCost: string
  laborCost: string
  subcontractCost: string
  transportCost: string
  otherCost: string
  directCost: string
  overhead: string
  hpp: string
  sellingPrice: string
  margin: string
  /** Margin as a share of the selling price, e.g. "16.67". */
  marginPercent: string
}

const sectionColumn: Record<CostSection, keyof CostTotals> = {
  material: 'materialCost',
  consumable: 'consumableCost',
  labor: 'laborCost',
  subcontract: 'subcontractCost',
  transport: 'transportCost',
  other: 'otherCost',
}

const dec = (v: DecimalInput | null | undefined) =>
  new D(v === null || v === undefined || v === '' ? 0 : v)
const toWeight = (v: Decimal) => v.toDecimalPlaces(3).toFixed(3)

/** Metres (length) or m² (sheet) of the pieces on a line. */
function pieceMeasure(line: CostLine) {
  const per = line.form === 'sheet' ? dec(line.length).times(dec(line.width)) : dec(line.length)
  return per.times(dec(line.qty))
}

/** Net weight of a line in kg. Counted items have no weight unless the material gives one. */
function lineWeight(line: CostLine) {
  if (line.basis === 'percent' || line.basis === 'per_kg') return new D(0)
  const perUnit = dec(line.weightPerUnit)
  if (line.form === 'unit') return dec(line.qty).times(perUnit)
  // Counted by the whole bar or sheet.
  if (line.basis === 'unit') return dec(line.qty).times(stockSize(line)).times(perUnit)
  return pieceMeasure(line).times(perUnit)
}

/** Length of a bar in m, or area of a sheet in m². */
const stockSize = (line: CostLine) =>
  line.form === 'sheet' ? dec(line.sheetWidth).times(dec(line.sheetLength)) : dec(line.stockLength)

/** Bars or sheets needed for the pieces plus waste, whole. */
function stockNeeded(line: CostLine) {
  const size = stockSize(line)
  if (size.lte(0)) return 0
  const needed = pieceMeasure(line)
    .times(dec(line.wastePercent).dividedBy(100).plus(1))
    .dividedBy(size)
  return needed.toDecimalPlaces(0, Decimal.ROUND_CEIL).toNumber()
}

/**
 * Works out every line and the totals of a version. Percent and per-kg lines
 * take the material cost and the total weight, so they are worked out last.
 */
export function calculateEstimate(lines: CostLine[], settings: CostSettings) {
  const results: LineResult[] = lines.map(() => ({
    weight: '0.000',
    stockCount: null,
    amount: '0.00',
  }))
  const sections = Object.fromEntries(costSections.map((s) => [s, new D(0)])) as Record<
    CostSection,
    Decimal
  >
  let totalWeight = new D(0)

  lines.forEach((line, i) => {
    if (line.basis === 'percent' || line.basis === 'per_kg') return
    const weight = lineWeight(line)
    const waste = dec(line.wastePercent).dividedBy(100).plus(1)
    let amount: Decimal
    let stockCount: number | null = null
    if (line.basis === 'kg') amount = weight.times(waste).times(dec(line.unitPrice))
    else if (line.basis === 'stock') {
      stockCount = stockNeeded(line)
      amount = new D(stockCount).times(dec(line.unitPrice))
    } else amount = dec(line.qty).times(waste).times(dec(line.unitPrice))
    const rounded = new D(toAmount(amount))
    results[i] = { weight: toWeight(weight), stockCount, amount: rounded.toFixed(2) }
    totalWeight = totalWeight.plus(new D(toWeight(weight)))
    sections[line.section] = sections[line.section].plus(rounded)
  })

  const materialCost = sections.material
  lines.forEach((line, i) => {
    if (line.basis !== 'percent' && line.basis !== 'per_kg') return
    const amount =
      line.basis === 'percent'
        ? materialCost.times(dec(line.qty)).dividedBy(100)
        : totalWeight.times(dec(line.unitPrice))
    const rounded = new D(toAmount(amount))
    results[i] = { weight: '0.000', stockCount: null, amount: rounded.toFixed(2) }
    sections[line.section] = sections[line.section].plus(rounded)
  })

  const directCost = costSections.reduce((sum, s) => sum.plus(sections[s]), new D(0))
  const overhead = new D(toAmount(directCost.times(dec(settings.overheadPercent)).dividedBy(100)))
  const hpp = directCost.plus(overhead)
  const sellingPrice = roundUp(
    hpp.times(dec(settings.markupPercent).dividedBy(100).plus(1)),
    settings.roundingStep,
  )
  const margin = sellingPrice.minus(hpp)

  const totals = {
    totalWeight: toWeight(totalWeight),
    directCost: toAmount(directCost),
    overhead: toAmount(overhead),
    hpp: toAmount(hpp),
    sellingPrice: toAmount(sellingPrice),
    margin: toAmount(margin),
    marginPercent: sellingPrice.gt(0)
      ? margin.dividedBy(sellingPrice).times(100).toDecimalPlaces(2).toFixed(2)
      : '0.00',
  } as CostTotals
  for (const s of costSections) totals[sectionColumn[s]] = toAmount(sections[s])
  return { lines: results, totals }
}

/** Up to the next multiple of `step` (whole rupiah when 0). */
function roundUp(value: Decimal, step: number) {
  const unit = step > 0 ? step : 1
  return value.dividedBy(unit).toDecimalPlaces(0, Decimal.ROUND_CEIL).times(unit)
}

/** Rounding steps offered for the selling price. */
export const roundingSteps = [0, 1_000, 10_000, 50_000, 100_000, 500_000, 1_000_000] as const

/**
 * What a project's estimate budgets per kind of project cost. Overhead has no
 * cost type of its own and is kept apart.
 */
export function budgetByCostType(t: {
  materialCost: DecimalInput
  consumableCost: DecimalInput
  laborCost: DecimalInput
  subcontractCost: DecimalInput
  transportCost: DecimalInput
  otherCost: DecimalInput
}) {
  return {
    material: toAmount(dec(t.materialCost).plus(dec(t.consumableCost))),
    labor: toAmount(dec(t.laborCost)),
    subcontract: toAmount(dec(t.subcontractCost)),
    other: toAmount(dec(t.transportCost).plus(dec(t.otherCost))),
  }
}
