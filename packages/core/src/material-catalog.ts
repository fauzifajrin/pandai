// The built-in material catalog and starter estimate templates every tenant starts with.
// Weights are nominal: JIS/DIN tables for rolled profiles, formulas for the rest.
// Prices start at 0; each tenant fills in its supplier prices.
import {
  type CostSection,
  hollowWeight,
  type JobKind,
  type LineBasis,
  type MaterialCategory,
  type MaterialForm,
  type PriceBasis,
  pipeWeight,
  plateWeight,
  rebarWeight,
} from './costing'

export interface CatalogMaterial {
  code: string
  category: MaterialCategory
  name: string
  spec: string | null
  form: MaterialForm
  weightPerUnit: string | null
  stockLength: string | null
  sheetWidth: string | null
  sheetLength: string | null
  unit: string
  priceBasis: PriceBasis
}

const SHEET = { sheetWidth: '1.22', sheetLength: '2.44' }
const n = (value: number) => String(value).replace('.', ',')
const num = (value: number) => String(value)

function bar(
  code: string,
  category: MaterialCategory,
  name: string,
  kgPerM: number,
  stockLength: number,
  priceBasis: PriceBasis,
  spec: string | null = 'SS400',
): CatalogMaterial {
  return {
    code,
    category,
    name,
    spec,
    form: 'length',
    weightPerUnit: num(kgPerM),
    stockLength: num(stockLength),
    sheetWidth: null,
    sheetLength: null,
    unit: 'batang',
    priceBasis,
  }
}

function sheet(
  code: string,
  category: MaterialCategory,
  name: string,
  kgPerM2: number,
  spec: string | null,
): CatalogMaterial {
  return {
    code,
    category,
    name,
    spec,
    form: 'sheet',
    weightPerUnit: num(kgPerM2),
    stockLength: null,
    ...SHEET,
    unit: 'lembar',
    priceBasis: 'stock',
  }
}

function counted(
  code: string,
  category: MaterialCategory,
  name: string,
  unit: string,
): CatalogMaterial {
  return {
    code,
    category,
    name,
    spec: null,
    form: 'unit',
    weightPerUnit: null,
    stockLength: null,
    sheetWidth: null,
    sheetLength: null,
    unit,
    priceBasis: 'unit',
  }
}

// [height × width × web × flange, kg/m]
const wf: [string, number][] = [
  ['100×50×5×7', 9.3],
  ['125×60×6×8', 13.2],
  ['150×75×5×7', 14],
  ['175×90×5×8', 18.1],
  ['200×100×5,5×8', 21.3],
  ['250×125×6×9', 29.6],
  ['300×150×6,5×9', 36.7],
  ['350×175×7×11', 49.6],
  ['400×200×8×13', 66],
]
const hBeam: [string, number][] = [
  ['100×100×6×8', 17.2],
  ['125×125×6,5×9', 23.8],
  ['150×150×7×10', 31.5],
  ['175×175×7,5×11', 40.2],
  ['200×200×8×12', 49.9],
  ['250×250×9×14', 72.4],
  ['300×300×10×15', 94],
]
const unp: [string, number][] = [
  ['50×38×5×7', 5.59],
  ['65×42×5,5×7,5', 7.09],
  ['75×40×5×7', 6.92],
  ['100×50×5×7,5', 9.36],
  ['125×65×6×8', 13.4],
  ['150×75×6,5×10', 18.6],
  ['200×80×7,5×11', 24.6],
]
const cnp: [string, number][] = [
  ['60×30×10×2,3', 2.25],
  ['75×45×15×2,3', 3.25],
  ['100×50×20×2,3', 4.06],
  ['100×50×20×3,2', 5.5],
  ['125×50×20×2,3', 4.51],
  ['125×50×20×3,2', 6.13],
  ['150×50×20×2,3', 4.96],
  ['150×50×20×3,2', 6.76],
  ['150×65×20×3,2', 7.51],
  ['200×75×20×3,2', 9.27],
]
const angle: [string, number][] = [
  ['25×25×3', 1.12],
  ['30×30×3', 1.36],
  ['40×40×4', 2.42],
  ['50×50×5', 3.77],
  ['60×60×6', 5.42],
  ['65×65×6', 5.91],
  ['75×75×6', 6.85],
  ['90×90×9', 12.1],
  ['100×100×10', 14.9],
]
// Black steel pipe, medium class: [nominal size, outside diameter, wall] in mm.
const pipes: [string, number, number][] = [
  ['1/2"', 21.3, 2.6],
  ['3/4"', 26.9, 2.6],
  ['1"', 33.7, 3.2],
  ['1 1/4"', 42.4, 3.2],
  ['1 1/2"', 48.3, 3.2],
  ['2"', 60.3, 3.6],
  ['2 1/2"', 76.1, 3.6],
  ['3"', 88.9, 4],
  ['4"', 114.3, 4.5],
]
// [width, height, wall] in mm.
const hollows: [number, number, number][] = [
  [20, 20, 1.2],
  [20, 40, 1.4],
  [30, 30, 1.4],
  [40, 40, 1.6],
  [40, 60, 1.6],
  [50, 50, 2],
  [50, 100, 2],
  [100, 100, 3],
]
const plates = [2, 3, 4, 5, 6, 8, 10, 12]
// Flat bar (plat strip): [width, thickness] in mm.
const flats: [number, number][] = [
  [25, 3],
  [30, 3],
  [30, 5],
  [40, 5],
  [50, 5],
]
const rebars = [8, 10, 12, 13, 16, 19, 22]
// Stainless pipe, as sold for railings: [nominal, outside diameter, wall].
const stainlessPipes: [string, number, number][] = [
  ['1"', 25.4, 1.2],
  ['1 1/2"', 38.1, 1.2],
  ['2"', 50.8, 1.5],
]

const key = (dims: string) => dims.toLowerCase().replaceAll('×', 'x').replaceAll(',', '.')

export const builtinMaterials: CatalogMaterial[] = [
  ...wf.map(([d, w]) => bar(`wf-${key(d)}`, 'wf', `WF ${d}`, w, 12, 'kg')),
  ...hBeam.map(([d, w]) => bar(`h-${key(d)}`, 'h_beam', `H-beam ${d}`, w, 12, 'kg')),
  ...unp.map(([d, w]) => bar(`unp-${key(d)}`, 'unp', `UNP ${d}`, w, 12, 'kg')),
  ...cnp.map(([d, w]) => bar(`cnp-${key(d)}`, 'cnp', `CNP ${d}`, w, 6, 'stock')),
  ...angle.map(([d, w]) => bar(`l-${key(d)}`, 'angle', `Siku ${d}`, w, 6, 'stock')),
  ...pipes.map(([size, od, t]) =>
    bar(
      `pipe-${key(size).replace('"', 'in').replace(' ', '-')}`,
      'pipe',
      `Pipa hitam ${size} (${n(od)}×${n(t)})`,
      pipeWeight(od, t),
      6,
      'stock',
      'Medium',
    ),
  ),
  ...hollows.map(([w, h, t]) =>
    bar(
      `hollow-${w}x${h}x${t}`,
      'hollow',
      `Hollow ${w}×${h}×${n(t)}`,
      hollowWeight(w, h, t),
      6,
      'stock',
      'Galvanis',
    ),
  ),
  ...plates.map((t) => sheet(`plate-${t}`, 'plate', `Plat hitam ${t} mm`, plateWeight(t), 'SS400')),
  ...flats.map(([w, t]) =>
    bar(
      `flat-${w}x${t}`,
      'plate',
      `Plat strip ${w}×${t}`,
      Math.round(w * t * 7.85) / 1000,
      6,
      'stock',
    ),
  ),
  ...rebars.map((d) =>
    bar(`rebar-d${d}`, 'rebar', `Besi beton D${d}`, rebarWeight(d), 12, 'stock', null),
  ),
  ...stainlessPipes.map(([size, od, t]) =>
    bar(
      `ss304-pipe-${key(size).replace('"', 'in').replace(' ', '-')}`,
      'stainless',
      `Pipa SS304 ${size} (${n(od)}×${n(t)})`,
      pipeWeight(od, t, 7.93),
      6,
      'stock',
      'SS304',
    ),
  ),
  bar(
    'ss304-hollow-40x40x1.2',
    'stainless',
    'Hollow SS304 40×40×1,2',
    hollowWeight(40, 40, 1.2, 7.93),
    6,
    'stock',
    'SS304',
  ),
  ...[1, 2, 3].map((t) =>
    sheet(`ss304-plate-${t}`, 'stainless', `Plat SS304 ${t} mm`, plateWeight(t, 7.93), 'SS304'),
  ),
  ...[2, 3].map((t) =>
    sheet(`ss316-plate-${t}`, 'stainless', `Plat SS316 ${t} mm`, plateWeight(t, 7.98), 'SS316'),
  ),
  counted('weld-rod-2.6', 'consumable', 'Kawat las RB-26 2,6 mm', 'kg'),
  counted('weld-rod-3.2', 'consumable', 'Kawat las RB-26 3,2 mm', 'kg'),
  counted('weld-rod-ss', 'consumable', 'Kawat las stainless 2,6 mm', 'kg'),
  counted('grinding-cut', 'consumable', 'Batu gerinda potong 4"', 'pcs'),
  counted('grinding-disc', 'consumable', 'Batu gerinda poles 4"', 'pcs'),
  counted('gas-oxygen', 'consumable', 'Gas oksigen', 'tabung'),
  counted('gas-lpg', 'consumable', 'Gas LPG 12 kg', 'tabung'),
  counted('paint-primer', 'consumable', 'Cat dasar (zinc chromate)', 'galon'),
  counted('paint-finish', 'consumable', 'Cat finish', 'galon'),
  counted('thinner', 'consumable', 'Thinner', 'liter'),
  counted('bolt-m12', 'consumable', 'Baut + mur M12', 'set'),
  counted('bolt-m16', 'consumable', 'Baut + mur M16', 'set'),
  counted('anchor-m12', 'consumable', 'Dynabolt M12', 'pcs'),
  counted('polycarbonate-6', 'other', 'Polycarbonate solid 6 mm', 'm²'),
  counted('spandek-0.35', 'other', 'Spandek galvalum 0,35 mm', 'm'),
]

/** A starter template line; `material` is a catalog code, resolved per tenant. */
export interface StarterLine {
  section: CostSection
  material?: string
  description: string
  basis: LineBasis
  length?: string
  width?: string
  qty: string
  unit: string
  wastePercent?: string
}

export interface StarterTemplate {
  code: string
  name: string
  kind: JobKind
  overheadPercent: string
  markupPercent: string
  roundingStep: number
  lines: StarterLine[]
}

const consumables: StarterLine = {
  section: 'consumable',
  description: 'Kawat las, gas, gerinda',
  basis: 'percent',
  qty: '5',
  unit: '%',
}
const paint: StarterLine = {
  section: 'consumable',
  material: 'paint-primer',
  description: 'Cat dasar (zinc chromate)',
  basis: 'unit',
  qty: '2',
  unit: 'galon',
}
const fabrication: StarterLine = {
  section: 'labor',
  description: 'Upah fabrikasi',
  basis: 'per_kg',
  qty: '1',
  unit: 'kg',
}
const delivery: StarterLine = {
  section: 'transport',
  description: 'Pengiriman ke lokasi',
  basis: 'unit',
  qty: '1',
  unit: 'rit',
}

/** Example jobs with typical quantities; the tenant adjusts them per job. */
export const starterTemplates: StarterTemplate[] = [
  {
    code: 'canopy',
    name: 'Kanopi baja 6 × 6 m',
    kind: 'canopy',
    overheadPercent: '10',
    markupPercent: '20',
    roundingStep: 10_000,
    lines: [
      {
        section: 'material',
        material: 'pipe-4in',
        description: 'Kolom pipa 4"',
        basis: 'stock',
        length: '3',
        qty: '4',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'wf-150x75x5x7',
        description: 'Balok WF 150',
        basis: 'kg',
        length: '6',
        qty: '4',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'hollow-40x40x1.6',
        description: 'Rangka atap hollow',
        basis: 'stock',
        length: '6',
        qty: '12',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'plate-10',
        description: 'Base plate 300 × 300',
        basis: 'stock',
        length: '0.3',
        width: '0.3',
        qty: '4',
        unit: 'pcs',
        wastePercent: '10',
      },
      {
        section: 'material',
        material: 'polycarbonate-6',
        description: 'Atap polycarbonate',
        basis: 'unit',
        qty: '36',
        unit: 'm²',
        wastePercent: '5',
      },
      consumables,
      paint,
      fabrication,
      { section: 'labor', description: 'Upah pemasangan', basis: 'unit', qty: '36', unit: 'm²' },
      {
        section: 'consumable',
        material: 'anchor-m12',
        description: 'Dynabolt M12',
        basis: 'unit',
        qty: '16',
        unit: 'pcs',
      },
      delivery,
    ],
  },
  {
    code: 'railing',
    name: 'Railing stainless 12 m',
    kind: 'railing',
    overheadPercent: '10',
    markupPercent: '25',
    roundingStep: 10_000,
    lines: [
      {
        section: 'material',
        material: 'ss304-pipe-1-1/2in',
        description: 'Handrail pipa SS 1 1/2"',
        basis: 'stock',
        length: '3',
        qty: '4',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'ss304-pipe-1in',
        description: 'Tiang & rail tengah pipa SS 1"',
        basis: 'stock',
        length: '1',
        qty: '30',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'plate-6',
        description: 'Dudukan tiang 100 × 100',
        basis: 'stock',
        length: '0.1',
        width: '0.1',
        qty: '10',
        unit: 'pcs',
        wastePercent: '10',
      },
      {
        section: 'consumable',
        material: 'weld-rod-ss',
        description: 'Kawat las stainless',
        basis: 'unit',
        qty: '2',
        unit: 'kg',
      },
      {
        section: 'consumable',
        description: 'Gerinda, poles, gas',
        basis: 'percent',
        qty: '3',
        unit: '%',
      },
      {
        section: 'labor',
        description: 'Upah fabrikasi & pasang',
        basis: 'unit',
        qty: '12',
        unit: 'm',
      },
      delivery,
    ],
  },
  {
    code: 'steel_structure',
    name: 'Konstruksi baja gudang',
    kind: 'steel_structure',
    overheadPercent: '12',
    markupPercent: '15',
    roundingStep: 100_000,
    lines: [
      {
        section: 'material',
        material: 'wf-300x150x6.5x9',
        description: 'Kolom WF 300',
        basis: 'kg',
        length: '6',
        qty: '8',
        unit: 'pcs',
        wastePercent: '3',
      },
      {
        section: 'material',
        material: 'wf-250x125x6x9',
        description: 'Rafter WF 250',
        basis: 'kg',
        length: '10',
        qty: '8',
        unit: 'pcs',
        wastePercent: '3',
      },
      {
        section: 'material',
        material: 'cnp-150x50x20x3.2',
        description: 'Gording CNP 150',
        basis: 'stock',
        length: '6',
        qty: '30',
        unit: 'pcs',
        wastePercent: '3',
      },
      {
        section: 'material',
        material: 'l-50x50x5',
        description: 'Bracing siku 50',
        basis: 'stock',
        length: '6',
        qty: '16',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'plate-12',
        description: 'Base plate & plat sambung',
        basis: 'stock',
        length: '0.4',
        width: '0.3',
        qty: '24',
        unit: 'pcs',
        wastePercent: '10',
      },
      {
        section: 'consumable',
        material: 'bolt-m16',
        description: 'Baut + mur M16',
        basis: 'unit',
        qty: '96',
        unit: 'set',
      },
      consumables,
      { ...paint, qty: '6' },
      fabrication,
      { section: 'labor', description: 'Upah erection', basis: 'per_kg', qty: '1', unit: 'kg' },
      { section: 'transport', description: 'Sewa crane', basis: 'unit', qty: '2', unit: 'hari' },
      delivery,
    ],
  },
  {
    code: 'grating',
    name: 'Grating plat strip',
    kind: 'grating',
    overheadPercent: '10',
    markupPercent: '20',
    roundingStep: 10_000,
    lines: [
      {
        section: 'material',
        material: 'flat-30x5',
        description: 'Bearing bar plat strip 30 × 5',
        basis: 'stock',
        length: '1',
        qty: '40',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'rebar-d8',
        description: 'Cross bar besi D8',
        basis: 'stock',
        length: '1',
        qty: '50',
        unit: 'pcs',
        wastePercent: '5',
      },
      {
        section: 'material',
        material: 'l-40x40x4',
        description: 'Rangka dudukan siku 40',
        basis: 'stock',
        length: '4',
        qty: '4',
        unit: 'pcs',
        wastePercent: '5',
      },
      consumables,
      {
        section: 'subcontract',
        description: 'Galvanis hot dip',
        basis: 'per_kg',
        qty: '1',
        unit: 'kg',
      },
      fabrication,
      delivery,
    ],
  },
]
