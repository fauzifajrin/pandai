import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { customers } from './customers'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

const money = (name: string) => numeric(name, { precision: 15, scale: 2 }).notNull().default('0')
const percent = (name: string) => numeric(name, { precision: 6, scale: 2 }).notNull().default('0')
const measure = (name: string) => numeric(name, { precision: 12, scale: 4 })

export const materialCategory = pgEnum('material_category', [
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
])

/** `length`: bought by the bar (kg per m). `sheet`: by the sheet (kg per m²). `unit`: counted. */
export const materialForm = pgEnum('material_form', ['length', 'sheet', 'unit'])

/** `kg`: price per kg. `stock`: per bar or sheet. `unit`: per counted unit. */
export const priceBasis = pgEnum('price_basis', ['kg', 'stock', 'unit'])

/**
 * The tenant's material catalog, started from a built-in list of common
 * profiles (`code` set) that the tenant prices and extends.
 */
export const materials = pgTable(
  'materials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    /** Built-in item this row came from; null for the tenant's own items. */
    code: text('code'),
    category: materialCategory('category').notNull(),
    name: text('name').notNull(),
    /** Grade or standard, e.g. "SS400", "SS304". */
    spec: text('spec'),
    form: materialForm('form').notNull(),
    /** kg per m for `length`, kg per m² for `sheet`. */
    weightPerUnit: measure('weight_per_unit'),
    /** Bar length in m, e.g. 6 or 12. */
    stockLength: measure('stock_length'),
    /** Sheet size in m, e.g. 1.22 × 2.44 (4 × 8 ft). */
    sheetWidth: measure('sheet_width'),
    sheetLength: measure('sheet_length'),
    /** What a `unit` item is counted in: kg, tabung, pcs, m². */
    unit: text('unit').notNull(),
    priceBasis: priceBasis('price_basis').notNull(),
    price: money('price'),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    unique('materials_tenant_id_uq').on(t.tenantId, t.id),
    uniqueIndex('materials_tenant_code_uq')
      .on(t.tenantId, t.code)
      .where(sql`${t.code} is not null`),
    index('materials_tenant_category_idx').on(t.tenantId, t.category, t.name),
    check('materials_price_positive', sql`${t.price} >= 0`),
    tenantIsolation('materials'),
  ],
)

/** Kind of fabrication job, for templates and filters. */
export const jobKind = pgEnum('job_kind', [
  'canopy',
  'railing',
  'steel_structure',
  'grating',
  'other',
])

/** HPP estimate of a job. Its numbers live in versions; the latest is the working one. */
export const estimates = pgTable(
  'estimates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text('number').notNull(),
    name: text('name').notNull(),
    kind: jobKind('kind').notNull().default('other'),
    customerId: uuid('customer_id'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('estimates_tenant_number_uq').on(t.tenantId, t.number),
    unique('estimates_tenant_id_uq').on(t.tenantId, t.id),
    index('estimates_tenant_updated_idx').on(t.tenantId, t.updatedAt),
    foreignKey({
      name: 'estimates_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    tenantIsolation('estimates'),
  ],
)

/**
 * One version of an estimate: its lines, overhead, markup and the totals
 * worked out from them. A version a quote was made from is locked.
 */
export const estimateVersions = pgTable(
  'estimate_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    estimateId: uuid('estimate_id').notNull(),
    version: integer('version').notNull(),
    overheadPercent: percent('overhead_percent'),
    /** Profit on top of HPP. */
    markupPercent: percent('markup_percent'),
    /** The selling price is rounded up to this step (0: not rounded). */
    roundingStep: integer('rounding_step').notNull().default(0),
    notes: text('notes'),
    totalWeight: numeric('total_weight', { precision: 14, scale: 3 }).notNull().default('0'),
    materialCost: money('material_cost'),
    consumableCost: money('consumable_cost'),
    laborCost: money('labor_cost'),
    subcontractCost: money('subcontract_cost'),
    transportCost: money('transport_cost'),
    otherCost: money('other_cost'),
    directCost: money('direct_cost'),
    overhead: money('overhead'),
    hpp: money('hpp'),
    sellingPrice: money('selling_price'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('estimate_versions_estimate_version_uq').on(t.estimateId, t.version),
    unique('estimate_versions_tenant_id_uq').on(t.tenantId, t.id),
    check('estimate_versions_rounding', sql`${t.roundingStep} >= 0`),
    foreignKey({
      name: 'estimate_versions_estimate_fk',
      columns: [t.tenantId, t.estimateId],
      foreignColumns: [estimates.tenantId, estimates.id],
    }).onDelete('cascade'),
    tenantIsolation('estimate_versions'),
  ],
)

export const costSection = pgEnum('cost_section', [
  'material',
  'consumable',
  'labor',
  'subcontract',
  'transport',
  'other',
])

/**
 * How a line's amount is worked out. `kg`: weight × price per kg. `stock`:
 * bars or sheets needed × price each. `unit`: qty × price. `percent`: qty %
 * of the material cost. `per_kg`: total material weight × rate.
 */
export const lineBasis = pgEnum('line_basis', ['kg', 'stock', 'unit', 'percent', 'per_kg'])

/** A cost line (BOM row, consumable, labor, subcon, transport) of a version. */
export const estimateLines = pgTable(
  'estimate_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    versionId: uuid('version_id').notNull(),
    section: costSection('section').notNull(),
    position: integer('position').notNull(),
    materialId: uuid('material_id'),
    description: text('description').notNull(),
    basis: lineBasis('basis').notNull(),
    // Copied from the material, so later catalog changes don't move old versions.
    form: materialForm('form').notNull().default('unit'),
    weightPerUnit: measure('weight_per_unit'),
    stockLength: measure('stock_length'),
    sheetWidth: measure('sheet_width'),
    sheetLength: measure('sheet_length'),
    /** Per piece, in m: the cut length, or the plate size. */
    length: measure('length'),
    width: measure('width'),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    unit: text('unit').notNull(),
    unitPrice: money('unit_price'),
    wastePercent: percent('waste_percent'),
    weight: numeric('weight', { precision: 14, scale: 3 }).notNull().default('0'),
    /** Bars or sheets to buy, for `stock`. */
    stockCount: integer('stock_count'),
    amount: money('amount'),
  },
  (t) => [
    index('estimate_lines_version_idx').on(t.versionId, t.section, t.position),
    foreignKey({
      name: 'estimate_lines_version_fk',
      columns: [t.tenantId, t.versionId],
      foreignColumns: [estimateVersions.tenantId, estimateVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'estimate_lines_material_fk',
      columns: [t.tenantId, t.materialId],
      foreignColumns: [materials.tenantId, materials.id],
      // Materials in use are deactivated, not deleted.
    }).onDelete('restrict'),
    tenantIsolation('estimate_lines'),
  ],
)

/**
 * The tenant's labor and service rates (upah, subkon, transport), picked on
 * estimate lines. Started from a built-in list (`code` set) priced at 0.
 */
export const serviceRates = pgTable(
  'service_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    /** Built-in item this row came from; null for the tenant's own items. */
    code: text('code'),
    /** `labor`, `subcontract` or `transport`. */
    section: costSection('section').notNull(),
    name: text('name').notNull(),
    /** `unit`: per counted unit. `per_kg`: per kg of the job's total material weight. */
    basis: lineBasis('basis').notNull(),
    unit: text('unit').notNull(),
    price: money('price'),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    index('service_rates_tenant_section_idx').on(t.tenantId, t.section, t.name),
    uniqueIndex('service_rates_tenant_code_uq')
      .on(t.tenantId, t.code)
      .where(sql`${t.code} is not null`),
    check('service_rates_price_positive', sql`${t.price} >= 0`),
    check('service_rates_section', sql`${t.section} in ('labor', 'subcontract', 'transport')`),
    check('service_rates_basis', sql`${t.basis} in ('unit', 'per_kg')`),
    tenantIsolation('service_rates'),
  ],
)

/** A line as saved in a template: the same fields a version line is typed with. */
export type TemplateLine = {
  section: string
  materialId: string | null
  description: string
  basis: string
  length: string | null
  width: string | null
  qty: string
  unit: string
  unitPrice: string
  wastePercent: string
}

/** A reusable starting point per kind of job, saved by the tenant. */
export const estimateTemplates = pgTable(
  'estimate_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    /** Built-in starter this row came from; null for the tenant's own. */
    code: text('code'),
    name: text('name').notNull(),
    kind: jobKind('kind').notNull(),
    overheadPercent: percent('overhead_percent'),
    markupPercent: percent('markup_percent'),
    roundingStep: integer('rounding_step').notNull().default(0),
    lines: jsonb('lines').$type<TemplateLine[]>().notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('estimate_templates_tenant_idx').on(t.tenantId, t.kind),
    uniqueIndex('estimate_templates_tenant_code_uq')
      .on(t.tenantId, t.code)
      .where(sql`${t.code} is not null`),
    tenantIsolation('estimate_templates'),
  ],
)
