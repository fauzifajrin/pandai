import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { tenantId, tenantIsolation } from './tenancy'

/**
 * Who changed what and when. Rows are written by the `audit_row()` trigger on
 * business tables and by the app for team changes; the app can read but never
 * edit or delete them.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    /** The signed-in user, or null for the system and the public quote link. */
    actorId: text('actor_id'),
    actorName: text('actor_name'),
    /** A platform admin acting inside the tenant with its permission. */
    impersonatorId: text('impersonator_id'),
    action: text('action').notNull().$type<'insert' | 'update' | 'delete'>(),
    /** Table name, e.g. `invoices`, or `member` for team changes. */
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    /** What a person calls the record: a document number or a name. */
    label: text('label'),
    /** Update: `{ column: [old, new] }`. Insert and delete: the row's values. */
    changes: jsonb('changes').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    index('audit_log_tenant_at_idx').on(t.tenantId, t.at),
    index('audit_log_entity_idx').on(t.tenantId, t.entity, t.entityId),
    tenantIsolation('audit_log'),
  ],
)
