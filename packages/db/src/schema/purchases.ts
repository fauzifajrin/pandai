import { sql } from 'drizzle-orm'
import {
  check,
  date,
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
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { materials } from './costing'
import { files } from './files'
import { projects } from './projects'
import { tenantId, tenantIsolation, timestamps } from './tenancy'
import { vendors } from './vendors'

/**
 * draft → ordered (sent to the vendor) → partial / received as goods arrive.
 * A draft or an order with nothing received can be cancelled.
 */
export const purchaseStatus = pgEnum('purchase_status', [
  'draft',
  'ordered',
  'partial',
  'received',
  'cancelled',
])

/** `unit`: price per piece (batang, lembar, pcs). `kg`: price per kg × weight. */
export const purchaseBasis = pgEnum('purchase_basis', ['unit', 'kg'])

export type PurchaseVendorSnapshot = {
  name: string
  address: string | null
  contactName: string | null
  phone: string | null
}

/** A purchase order (PO) to a vendor, optionally for one project. */
export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text('number').notNull(),
    vendorId: uuid('vendor_id').notNull(),
    /** The vendor as printed on the PO when it was ordered. */
    vendorSnapshot: jsonb('vendor_snapshot').$type<PurchaseVendorSnapshot>().notNull(),
    projectId: uuid('project_id'),
    issueDate: date('issue_date', { mode: 'string' }).notNull(),
    /** When the goods should arrive. */
    expectedDate: date('expected_date', { mode: 'string' }),
    status: purchaseStatus('status').notNull().default('draft'),
    /** PPN charged by a PKP vendor, e.g. 11; 0 for none. */
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('0'),
    subtotal: numeric('subtotal', { precision: 15, scale: 2 }).notNull().default('0'),
    tax: numeric('tax', { precision: 15, scale: 2 }).notNull().default('0'),
    total: numeric('total', { precision: 15, scale: 2 }).notNull().default('0'),
    /** Printed as bullet points: payment, delivery, quality. */
    terms: text('terms'),
    notes: text('notes'),
    orderedAt: timestamp('ordered_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    unique('purchase_orders_tenant_id_uq').on(t.tenantId, t.id),
    unique('purchase_orders_tenant_number_uq').on(t.tenantId, t.number),
    index('purchase_orders_tenant_date_idx').on(t.tenantId, t.issueDate),
    index('purchase_orders_vendor_idx').on(t.tenantId, t.vendorId),
    index('purchase_orders_project_idx').on(t.tenantId, t.projectId),
    foreignKey({
      name: 'purchase_orders_vendor_fk',
      columns: [t.tenantId, t.vendorId],
      foreignColumns: [vendors.tenantId, vendors.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'purchase_orders_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    check('purchase_orders_total_positive', sql`${t.total} >= 0`),
    tenantIsolation('purchase_orders'),
  ],
)

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    position: integer('position').notNull(),
    /** Catalog item, so received goods can go into stock. */
    materialId: uuid('material_id'),
    description: text('description').notNull(),
    basis: purchaseBasis('basis').notNull().default('unit'),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    unit: text('unit').notNull(),
    /** kg per piece; required when priced per kg. */
    weightPerUnit: numeric('weight_per_unit', { precision: 14, scale: 3 }),
    /** Per piece for `unit`, per kg for `kg`. */
    unitPrice: numeric('unit_price', { precision: 15, scale: 2 }).notNull(),
    amount: numeric('amount', { precision: 15, scale: 2 }).notNull(),
    receivedQty: numeric('received_qty', { precision: 14, scale: 3 }).notNull().default('0'),
  },
  (t) => [
    unique('purchase_order_items_tenant_id_uq').on(t.tenantId, t.id),
    index('purchase_order_items_order_idx').on(t.purchaseOrderId, t.position),
    foreignKey({
      name: 'purchase_order_items_order_fk',
      columns: [t.tenantId, t.purchaseOrderId],
      foreignColumns: [purchaseOrders.tenantId, purchaseOrders.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'purchase_order_items_material_fk',
      columns: [t.tenantId, t.materialId],
      foreignColumns: [materials.tenantId, materials.id],
    }).onDelete('restrict'),
    check('purchase_order_items_qty_positive', sql`${t.qty} > 0`),
    check(
      'purchase_order_items_received_range',
      sql`${t.receivedQty} >= 0 and ${t.receivedQty} <= ${t.qty}`,
    ),
    check(
      'purchase_order_items_kg_needs_weight',
      sql`${t.basis} = 'unit' or ${t.weightPerUnit} > 0`,
    ),
    tenantIsolation('purchase_order_items'),
  ],
)

/** One delivery of goods from the vendor against a PO. */
export const purchaseReceipts = pgTable(
  'purchase_receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    /** The vendor's surat jalan number. */
    reference: text('reference'),
    notes: text('notes'),
    /** Photo of the vendor's surat jalan. */
    fileId: uuid('file_id'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('purchase_receipts_tenant_id_uq').on(t.tenantId, t.id),
    index('purchase_receipts_order_idx').on(t.purchaseOrderId, t.date),
    foreignKey({
      name: 'purchase_receipts_order_fk',
      columns: [t.tenantId, t.purchaseOrderId],
      foreignColumns: [purchaseOrders.tenantId, purchaseOrders.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'purchase_receipts_file_fk',
      columns: [t.tenantId, t.fileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    tenantIsolation('purchase_receipts'),
  ],
)

export const purchaseReceiptItems = pgTable(
  'purchase_receipt_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    receiptId: uuid('receipt_id').notNull(),
    purchaseOrderItemId: uuid('purchase_order_item_id').notNull(),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
  },
  (t) => [
    index('purchase_receipt_items_receipt_idx').on(t.receiptId),
    foreignKey({
      name: 'purchase_receipt_items_receipt_fk',
      columns: [t.tenantId, t.receiptId],
      foreignColumns: [purchaseReceipts.tenantId, purchaseReceipts.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'purchase_receipt_items_item_fk',
      columns: [t.tenantId, t.purchaseOrderItemId],
      foreignColumns: [purchaseOrderItems.tenantId, purchaseOrderItems.id],
    }).onDelete('cascade'),
    check('purchase_receipt_items_qty_positive', sql`${t.qty} > 0`),
    tenantIsolation('purchase_receipt_items'),
  ],
)
