import { sql } from 'drizzle-orm'
import {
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
import { cashTransactions } from './cash'
import { files } from './files'
import { projects } from './projects'
import { tenantId, tenantIsolation, timestamps } from './tenancy'
import { vendors } from './vendors'

const money = (name: string) => numeric(name, { precision: 15, scale: 2 })
const meter = (name: string) => numeric(name, { precision: 12, scale: 1 })

export const assetCategory = pgEnum('asset_category', [
  'welding',
  'power',
  'vehicle',
  'lifting',
  'tool',
  'property',
  'office',
  'other',
])

/** `active`: in working order. `retired`: sold or scrapped, kept for its history. */
export const assetStatus = pgEnum('asset_status', ['active', 'repair', 'broken', 'retired'])

/** What the hour meter or odometer counts. */
export const assetMeterUnit = pgEnum('asset_meter_unit', ['km', 'hours'])

/** Equipment, vehicles and property the company owns: mesin las, genset, pick up, workshop. */
export const assets = pgTable(
  'assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    /** The tenant's own label, e.g. "LAS-01", painted or stuck on the machine. */
    code: text('code'),
    name: text('name').notNull(),
    category: assetCategory('category').notNull(),
    /** Merk / tipe. */
    brand: text('brand'),
    /** No. seri, or no. rangka for a vehicle. */
    serialNumber: text('serial_number'),
    /** Nomor polisi. */
    plateNumber: text('plate_number'),
    status: assetStatus('status').notNull().default('active'),
    purchasedOn: date('purchased_on', { mode: 'string' }),
    purchasePrice: money('purchase_price'),
    meterUnit: assetMeterUnit('meter_unit'),
    /** Latest km or hour-meter reading. */
    meterReading: meter('meter_reading'),
    meterReadOn: date('meter_read_on', { mode: 'string' }),
    /** The project it is out at; null while it's at `location`. */
    projectId: uuid('project_id'),
    /** Where it is kept when not out at a project: workshop, gudang, a person's name. */
    location: text('location'),
    photoFileId: uuid('photo_file_id'),
    notes: text('notes'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    unique('assets_tenant_id_uq').on(t.tenantId, t.id),
    uniqueIndex('assets_tenant_code_uq')
      .on(t.tenantId, sql`lower(${t.code})`)
      .where(sql`${t.code} is not null`),
    index('assets_project_idx').on(t.tenantId, t.projectId),
    foreignKey({
      name: 'assets_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'assets_photo_fk',
      columns: [t.tenantId, t.photoFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    check(
      'assets_meter',
      sql`${t.meterUnit} is not null or (${t.meterReading} is null and ${t.meterReadOn} is null)`,
    ),
    check('assets_meter_positive', sql`${t.meterReading} is null or ${t.meterReading} >= 0`),
    tenantIsolation('assets'),
  ],
)

/**
 * Something that comes due again and again: a service every 3 months or
 * 250 hours, the yearly vehicle tax, KIR every 6 months. `nextDueOn` and
 * `nextDueMeter` hold the next one; null on both means nothing is planned.
 */
export const assetSchedules = pgTable(
  'asset_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    assetId: uuid('asset_id').notNull(),
    name: text('name').notNull(),
    intervalMonths: integer('interval_months'),
    intervalMeter: meter('interval_meter'),
    nextDueOn: date('next_due_on', { mode: 'string' }),
    nextDueMeter: meter('next_due_meter'),
    notes: text('notes'),
    /** The reminder already sent for the current due: `soon` (coming up) or `overdue`. */
    remindedStage: text('reminded_stage'),
    ...timestamps(),
  },
  (t) => [
    unique('asset_schedules_tenant_id_uq').on(t.tenantId, t.id),
    index('asset_schedules_asset_idx').on(t.tenantId, t.assetId),
    index('asset_schedules_due_idx').on(t.tenantId, t.nextDueOn),
    foreignKey({
      name: 'asset_schedules_asset_fk',
      columns: [t.tenantId, t.assetId],
      foreignColumns: [assets.tenantId, assets.id],
    }).onDelete('cascade'),
    check(
      'asset_schedules_interval_positive',
      sql`(${t.intervalMonths} is null or ${t.intervalMonths} > 0) and (${t.intervalMeter} is null or ${t.intervalMeter} > 0)`,
    ),
    check(
      'asset_schedules_reminded_stage',
      sql`${t.remindedStage} is null or ${t.remindedStage} in ('soon', 'overdue')`,
    ),
    tenantIsolation('asset_schedules'),
  ],
)

/** A service, repair or renewal that was done, with what it cost and who did it. */
export const assetServices = pgTable(
  'asset_services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    assetId: uuid('asset_id').notNull(),
    /** The schedule this service fulfilled; its next due moved on. */
    scheduleId: uuid('schedule_id').references(() => assetSchedules.id, { onDelete: 'set null' }),
    date: date('date', { mode: 'string' }).notNull(),
    title: text('title').notNull(),
    meterReading: meter('meter_reading'),
    cost: money('cost'),
    /** The workshop (bengkel) or supplier that did it. */
    vendorId: uuid('vendor_id'),
    /** Money out recorded in the cash book together with this service. */
    cashTransactionId: uuid('cash_transaction_id').references(() => cashTransactions.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('asset_services_tenant_id_uq').on(t.tenantId, t.id),
    index('asset_services_asset_idx').on(t.tenantId, t.assetId, t.date),
    uniqueIndex('asset_services_cash_uq').on(t.cashTransactionId),
    foreignKey({
      name: 'asset_services_asset_fk',
      columns: [t.tenantId, t.assetId],
      foreignColumns: [assets.tenantId, assets.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'asset_services_vendor_fk',
      columns: [t.tenantId, t.vendorId],
      foreignColumns: [vendors.tenantId, vendors.id],
    }).onDelete('restrict'),
    check('asset_services_cost_positive', sql`${t.cost} is null or ${t.cost} >= 0`),
    tenantIsolation('asset_services'),
  ],
)

/** Where an asset went: out to a project, or back to the workshop. The latest one is on the asset. */
export const assetMoves = pgTable(
  'asset_moves',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    assetId: uuid('asset_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    projectId: uuid('project_id'),
    location: text('location'),
    /** The asset's own location before this move, so undoing the move can put it back. */
    previousLocation: text('previous_location'),
    notes: text('notes'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('asset_moves_tenant_id_uq').on(t.tenantId, t.id),
    index('asset_moves_asset_idx').on(t.tenantId, t.assetId, t.date),
    index('asset_moves_project_idx').on(t.tenantId, t.projectId),
    foreignKey({
      name: 'asset_moves_asset_fk',
      columns: [t.tenantId, t.assetId],
      foreignColumns: [assets.tenantId, assets.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'asset_moves_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    tenantIsolation('asset_moves'),
  ],
)
