import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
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
import { materials } from './costing'
import { projects } from './projects'
import { purchaseReceipts } from './purchases'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

/** Something kept in the warehouse, counted in one unit (batang, lembar, kg, pcs). */
export const stockItems = pgTable(
  'stock_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    /** Catalog item, so PO lines picked from the catalog land on the same stock item. */
    materialId: uuid('material_id'),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    /** Warn when the balance drops to this. */
    minQty: numeric('min_qty', { precision: 14, scale: 3 }),
    location: text('location'),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    unique('stock_items_tenant_id_uq').on(t.tenantId, t.id),
    uniqueIndex('stock_items_tenant_name_unit_uq').on(t.tenantId, sql`lower(${t.name})`, t.unit),
    index('stock_items_material_idx').on(t.tenantId, t.materialId),
    foreignKey({
      name: 'stock_items_material_fk',
      columns: [t.tenantId, t.materialId],
      foreignColumns: [materials.tenantId, materials.id],
    }).onDelete('restrict'),
    tenantIsolation('stock_items'),
  ],
)

/**
 * `purchase`: arrived on a PO bought for the warehouse. `in`: counted in by hand
 * (opening stock, a gift). `use`: taken for a project. `return`: left over and
 * brought back from a project. `adjust`: stock count (opname) correction.
 */
export const stockMovementKind = pgEnum('stock_movement_kind', [
  'purchase',
  'in',
  'use',
  'return',
  'adjust',
])

/** Every change to a stock item's balance; the balance is their sum. */
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    stockItemId: uuid('stock_item_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    kind: stockMovementKind('kind').notNull(),
    /** Positive in, negative out. */
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    /**
     * Rupiah per unit: the price paid for what came in, the average cost of what
     * went to (or came back from) a project.
     */
    unitCost: numeric('unit_cost', { precision: 15, scale: 2 }),
    projectId: uuid('project_id'),
    purchaseReceiptId: uuid('purchase_receipt_id'),
    notes: text('notes'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('stock_movements_tenant_id_uq').on(t.tenantId, t.id),
    index('stock_movements_item_idx').on(t.tenantId, t.stockItemId, t.date),
    index('stock_movements_project_idx').on(t.tenantId, t.projectId),
    foreignKey({
      name: 'stock_movements_item_fk',
      columns: [t.tenantId, t.stockItemId],
      foreignColumns: [stockItems.tenantId, stockItems.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'stock_movements_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stock_movements_receipt_fk',
      columns: [t.tenantId, t.purchaseReceiptId],
      foreignColumns: [purchaseReceipts.tenantId, purchaseReceipts.id],
    }).onDelete('cascade'),
    check('stock_movements_qty_nonzero', sql`${t.qty} <> 0`),
    check(
      'stock_movements_direction',
      sql`(${t.kind} in ('purchase', 'in', 'return') and ${t.qty} > 0)
        or (${t.kind} = 'use' and ${t.qty} < 0)
        or ${t.kind} = 'adjust'`,
    ),
    check(
      'stock_movements_project',
      sql`(${t.kind} in ('use', 'return')) = (${t.projectId} is not null)`,
    ),
    tenantIsolation('stock_movements'),
  ],
)

export const offcutStatus = pgEnum('offcut_status', ['available', 'used', 'scrapped'])

/**
 * A usable leftover piece (sisa potongan), e.g. 2,4 m of pipe or a 600 × 1200
 * plate, kept to be used on a later job. Its cost was already on the job it
 * came from, so it carries no value.
 */
export const offcuts = pgTable(
  'offcuts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    materialId: uuid('material_id'),
    description: text('description').notNull(),
    /** Free text: "2,4 m", "600 × 1200 mm". */
    size: text('size').notNull(),
    qty: integer('qty').notNull().default(1),
    location: text('location'),
    sourceProjectId: uuid('source_project_id'),
    status: offcutStatus('status').notNull().default('available'),
    usedProjectId: uuid('used_project_id'),
    usedOn: date('used_on', { mode: 'string' }),
    notes: text('notes'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    unique('offcuts_tenant_id_uq').on(t.tenantId, t.id),
    index('offcuts_tenant_status_idx').on(t.tenantId, t.status),
    foreignKey({
      name: 'offcuts_material_fk',
      columns: [t.tenantId, t.materialId],
      foreignColumns: [materials.tenantId, materials.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'offcuts_source_project_fk',
      columns: [t.tenantId, t.sourceProjectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'offcuts_used_project_fk',
      columns: [t.tenantId, t.usedProjectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    check('offcuts_qty_positive', sql`${t.qty} > 0`),
    tenantIsolation('offcuts'),
  ],
)
