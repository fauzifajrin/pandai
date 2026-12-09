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
import { customers } from './customers'
import { files } from './files'
import { quotes } from './quotes'
import { taxMode } from './settings'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

const money = (name: string) => numeric(name, { precision: 15, scale: 2 }).notNull()

/**
 * Stages of a fabrication job: persiapan, fabrikasi, kirim/pasang, selesai,
 * retensi (maintenance period before the retention is paid), tutup.
 */
export const projectStatus = pgEnum('project_status', [
  'preparation',
  'fabrication',
  'delivery',
  'completed',
  'retention',
  'closed',
  'cancelled',
])

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text('number').notNull(),
    name: text('name').notNull(),
    customerId: uuid('customer_id').notNull(),
    /** The accepted quote this project came from; null for a project made from a PO alone. */
    quoteId: uuid('quote_id'),
    status: projectStatus('status').notNull().default('preparation'),
    location: text('location'),
    poNumber: text('po_number'),
    poDate: date('po_date'),
    poFileId: uuid('po_file_id'),
    startDate: date('start_date'),
    targetDate: date('target_date'),
    /** Contract value before PPN. */
    contractValue: money('contract_value'),
    taxMode: taxMode('tax_mode').notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull(),
    taxBase: money('tax_base'),
    tax: money('tax'),
    total: money('total'),
    /**
     * Percent of each termin invoice held back as retention, billed separately
     * after the maintenance period. 0 when retention is its own termin, or none.
     */
    retentionPercent: numeric('retention_percent', { precision: 5, scale: 2 })
      .notNull()
      .default('0'),
    /** Internal only. */
    notes: text('notes'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('projects_tenant_number_uq').on(t.tenantId, t.number),
    // One project per quote. NULLs (projects without a quote) don't collide.
    uniqueIndex('projects_tenant_quote_uq').on(t.tenantId, t.quoteId),
    unique('projects_tenant_id_uq').on(t.tenantId, t.id),
    index('projects_tenant_status_idx').on(t.tenantId, t.status, t.targetDate),
    index('projects_customer_id_idx').on(t.customerId),
    foreignKey({
      name: 'projects_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'projects_po_file_fk',
      columns: [t.tenantId, t.poFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    foreignKey({
      name: 'projects_quote_fk',
      columns: [t.tenantId, t.quoteId],
      foreignColumns: [quotes.tenantId, quotes.id],
    }).onDelete('restrict'),
    tenantIsolation('projects'),
  ],
)

/** Payment schedule (termin): DP 30%, progres 40%, pelunasan 25%, retensi 5%. */
export const projectTerms = pgTable(
  'project_terms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    projectId: uuid('project_id').notNull(),
    position: integer('position').notNull(),
    label: text('label').notNull(),
    /** Share of the contract total, in percent. Amounts are derived, so they follow contract changes. */
    percent: numeric('percent', { precision: 5, scale: 2 }).notNull(),
    /** When it is due, e.g. "setelah BAST". */
    note: text('note'),
    /** The termin is billed only with a signed BAST attached. */
    requiresBast: boolean('requires_bast').notNull().default(false),
  },
  (t) => [
    index('project_terms_project_id_idx').on(t.projectId, t.position),
    unique('project_terms_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'project_terms_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('cascade'),
    tenantIsolation('project_terms'),
  ],
)

export const projectActivityKind = pgEnum('project_activity_kind', ['created', 'status'])

/** Timeline of a project: when it was created and every stage change. */
export const projectActivities = pgTable(
  'project_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    projectId: uuid('project_id').notNull(),
    kind: projectActivityKind('kind').notNull(),
    fromStatus: projectStatus('from_status'),
    toStatus: projectStatus('to_status'),
    note: text('note'),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** Kept so the timeline still reads right after the user is removed. */
    actorName: text('actor_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('project_activities_project_idx').on(t.projectId, t.createdAt),
    foreignKey({
      name: 'project_activities_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('cascade'),
    tenantIsolation('project_activities'),
  ],
)

/**
 * A report from the site or the workshop: how far the job is, what was done
 * today, what is holding it up, with photos. Usually sent by the mandor from a phone.
 */
export const projectUpdates = pgTable(
  'project_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    projectId: uuid('project_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    /** Overall progress of the job, 0–100. */
    percent: integer('percent'),
    workDone: text('work_done'),
    /** Kendala: waiting for material, rain, client changes. */
    issues: text('issues'),
    /** Workers on the job that day. */
    workers: integer('workers'),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    ...timestamps(),
  },
  (t) => [
    unique('project_updates_tenant_id_uq').on(t.tenantId, t.id),
    index('project_updates_project_idx').on(t.tenantId, t.projectId, t.date),
    foreignKey({
      name: 'project_updates_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('cascade'),
    check('project_updates_percent_range', sql`${t.percent} between 0 and 100`),
    check('project_updates_workers_range', sql`${t.workers} >= 0`),
    tenantIsolation('project_updates'),
  ],
)

export const projectUpdatePhotos = pgTable(
  'project_update_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    updateId: uuid('update_id').notNull(),
    fileId: uuid('file_id').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    index('project_update_photos_update_idx').on(t.updateId, t.position),
    uniqueIndex('project_update_photos_file_uq').on(t.tenantId, t.fileId),
    foreignKey({
      name: 'project_update_photos_update_fk',
      columns: [t.tenantId, t.updateId],
      foreignColumns: [projectUpdates.tenantId, projectUpdates.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'project_update_photos_file_fk',
      columns: [t.tenantId, t.fileId],
      foreignColumns: [files.tenantId, files.id],
    }).onDelete('restrict'),
    tenantIsolation('project_update_photos'),
  ],
)
