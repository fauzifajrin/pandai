import {
  date,
  foreignKey,
  index,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { customers } from './customers'
import { files } from './files'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

export const leadSource = pgEnum('lead_source', [
  'whatsapp',
  'website',
  'phone',
  'referral',
  'walk_in',
  'other',
])

/** Where a prospective job stands before (and right after) it becomes a quote. */
export const leadStage = pgEnum('lead_stage', [
  'new',
  'contacted',
  'survey',
  'quoted',
  'won',
  'lost',
])

/** A prospective job: someone asked for a price, not yet a customer with a quote. */
export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    /** The person asking. */
    name: text('name').notNull(),
    company: text('company'),
    phone: text('phone'),
    email: text('email'),
    location: text('location'),
    /** What they need, e.g. "Railing SUS 304, tangga". */
    jobType: text('job_type'),
    /** Rough size or quantity as they told it. */
    quantity: text('quantity'),
    description: text('description'),
    estimatedValue: numeric('estimated_value', { precision: 15, scale: 2 }),
    source: leadSource('source').notNull().default('whatsapp'),
    stage: leadStage('stage').notNull().default('new'),
    stageChangedAt: timestamp('stage_changed_at', { withTimezone: true }).notNull().defaultNow(),
    lostReason: text('lost_reason'),
    followUpOn: date('follow_up_on', { mode: 'string' }),
    assignedTo: text('assigned_to').references(() => user.id, { onDelete: 'set null' }),
    /** Set once the lead is turned into a customer. */
    customerId: uuid('customer_id'),
    /** The quote made for it; revisions share the base number. */
    quoteBaseNumber: text('quote_base_number'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('leads_tenant_stage_idx').on(t.tenantId, t.stage, t.createdAt),
    index('leads_tenant_quote_idx').on(t.tenantId, t.quoteBaseNumber),
    unique('leads_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'leads_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    tenantIsolation('leads'),
  ],
)

export const leadNoteKind = pgEnum('lead_note_kind', ['created', 'note', 'stage'])

/** Follow-up log of a lead: notes typed by staff and stage changes. */
export const leadNotes = pgTable(
  'lead_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    leadId: uuid('lead_id').notNull(),
    kind: leadNoteKind('kind').notNull(),
    fromStage: leadStage('from_stage'),
    toStage: leadStage('to_stage'),
    body: text('body'),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** Kept so the log still reads right after the user is removed. */
    actorName: text('actor_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('lead_notes_lead_idx').on(t.leadId, t.createdAt),
    foreignKey({
      name: 'lead_notes_lead_fk',
      columns: [t.tenantId, t.leadId],
      foreignColumns: [leads.tenantId, leads.id],
    }).onDelete('cascade'),
    tenantIsolation('lead_notes'),
  ],
)

/** Photos and drawings attached to a lead. */
export const leadFiles = pgTable(
  'lead_files',
  {
    tenantId: tenantId(),
    leadId: uuid('lead_id').notNull(),
    fileId: uuid('file_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('lead_files_uq').on(t.tenantId, t.leadId, t.fileId),
    foreignKey({
      name: 'lead_files_lead_fk',
      columns: [t.tenantId, t.leadId],
      foreignColumns: [leads.tenantId, leads.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'lead_files_file_fk',
      columns: [t.tenantId, t.fileId],
      foreignColumns: [files.tenantId, files.id],
    }).onDelete('restrict'),
    tenantIsolation('lead_files'),
  ],
)
