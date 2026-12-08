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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { customers } from './customers'
import { files } from './files'
import { projects } from './projects'
import { type CustomerSnapshot, quoteItems } from './quotes'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

/** `sent`: the goods left the workshop. `delivered`: the customer signed for them. */
export const deliveryStatus = pgEnum('delivery_status', ['draft', 'sent', 'delivered', 'cancelled'])

/** Surat jalan: goods sent for a project. A project can be delivered in several parts. */
export const deliveryOrders = pgTable(
  'delivery_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text('number').notNull(),
    status: deliveryStatus('status').notNull().default('draft'),
    date: date('date').notNull(),
    projectId: uuid('project_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    customerSnapshot: jsonb('customer_snapshot').$type<CustomerSnapshot>().notNull(),
    /** Where the goods go; the project site unless typed otherwise. */
    shipTo: text('ship_to').notNull(),
    /** Who is expected to receive them on site. */
    recipientName: text('recipient_name'),
    recipientPhone: text('recipient_phone'),
    /** Vehicle and plate, e.g. "Colt diesel B 9123 KX". */
    vehicle: text('vehicle'),
    driverName: text('driver_name'),
    notes: text('notes'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** Filled when the customer signs: who signed, on which day, and the scan. */
    receivedBy: text('received_by'),
    receivedDate: date('received_date'),
    signedFileId: uuid('signed_file_id'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('delivery_orders_tenant_number_uq').on(t.tenantId, t.number),
    unique('delivery_orders_tenant_id_uq').on(t.tenantId, t.id),
    index('delivery_orders_tenant_date_idx').on(t.tenantId, t.date),
    index('delivery_orders_project_idx').on(t.tenantId, t.projectId),
    check(
      'delivery_orders_received',
      sql`${t.status} <> 'delivered' or (${t.receivedBy} is not null and ${t.receivedDate} is not null)`,
    ),
    foreignKey({
      name: 'delivery_orders_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'delivery_orders_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'delivery_orders_signed_file_fk',
      columns: [t.tenantId, t.signedFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    tenantIsolation('delivery_orders'),
  ],
)

/**
 * A line on a surat jalan. Lines picked from the project's quote keep the
 * quote item, so partial deliveries add up against what was ordered.
 */
export const deliveryOrderItems = pgTable(
  'delivery_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    deliveryOrderId: uuid('delivery_order_id').notNull(),
    position: integer('position').notNull(),
    quoteItemId: uuid('quote_item_id'),
    description: text('description').notNull(),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    unit: text('unit').notNull(),
    notes: text('notes'),
  },
  (t) => [
    index('delivery_order_items_order_idx').on(t.deliveryOrderId, t.position),
    index('delivery_order_items_quote_item_idx').on(t.quoteItemId),
    check('delivery_order_items_qty_positive', sql`${t.qty} > 0`),
    foreignKey({
      name: 'delivery_order_items_order_fk',
      columns: [t.tenantId, t.deliveryOrderId],
      foreignColumns: [deliveryOrders.tenantId, deliveryOrders.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'delivery_order_items_quote_item_fk',
      columns: [t.tenantId, t.quoteItemId],
      foreignColumns: [quoteItems.tenantId, quoteItems.id],
    }).onDelete('restrict'),
    tenantIsolation('delivery_order_items'),
  ],
)

export const bastStatus = pgEnum('bast_status', ['draft', 'signed', 'cancelled'])

/**
 * Berita acara serah terima: both parties confirm the work was checked and
 * handed over at a given progress. A signed BAST can be attached to a termin
 * invoice that needs one.
 */
export const basts = pgTable(
  'basts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text('number').notNull(),
    status: bastStatus('status').notNull().default('draft'),
    date: date('date').notNull(),
    projectId: uuid('project_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    /** Pekerjaan yang diserahkan. */
    scopeOfWork: text('scope_of_work').notNull(),
    /** PO or contract number printed as "Our Reff. No.". */
    reference: text('reference'),
    /** Work done at handover, 1–100. */
    progress: integer('progress').notNull(),
    /** City printed before the date. */
    location: text('location').notNull(),
    // Pihak pertama: the customer.
    party1Name: text('party1_name').notNull(),
    party1Title: text('party1_title'),
    party1Company: text('party1_company').notNull(),
    party1Address: text('party1_address').notNull(),
    // Pihak kedua: the tenant.
    party2Name: text('party2_name').notNull(),
    party2Title: text('party2_title'),
    party2Company: text('party2_company').notNull(),
    party2Address: text('party2_address').notNull(),
    notes: text('notes'),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    signedFileId: uuid('signed_file_id'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('basts_tenant_number_uq').on(t.tenantId, t.number),
    unique('basts_tenant_id_uq').on(t.tenantId, t.id),
    index('basts_tenant_date_idx').on(t.tenantId, t.date),
    index('basts_project_idx').on(t.tenantId, t.projectId),
    check('basts_progress_range', sql`${t.progress} between 1 and 100`),
    foreignKey({
      name: 'basts_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'basts_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'basts_signed_file_fk',
      columns: [t.tenantId, t.signedFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    tenantIsolation('basts'),
  ],
)
