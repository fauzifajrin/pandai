import {
  foreignKey,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { assets } from './assets'
import { user } from './auth'
import { invoices } from './invoices'
import { leads } from './leads'
import { projects } from './projects'
import { quotes } from './quotes'
import { tenantId, tenantIsolation } from './tenancy'

export const notificationKind = pgEnum('notification_kind', [
  'quote_viewed',
  'quote_accepted',
  'quote_rejected',
  'invoice_due_soon',
  'invoice_overdue',
  /** The platform's subscription invoice is due soon or today. */
  'billing_due',
  /** The subscription lapsed and the tenant is read-only. */
  'billing_read_only',
  /** A progress report from the field mentions a problem (kendala). */
  'project_issue',
  /** Someone asked for a quote through the company website. */
  'lead_received',
  /** Last month's invoices with PPN still lack a faktur pajak number before the 20th. */
  'tax_invoice_due',
  /** Asset services, renewals or inspections coming due or overdue. */
  'asset_service_due',
])

/** Things that happened in a tenant that its members should see, newest first. */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    kind: notificationKind('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    /** The quote the notification is about; the app links to it. */
    quoteId: uuid('quote_id'),
    invoiceId: uuid('invoice_id'),
    projectId: uuid('project_id'),
    leadId: uuid('lead_id'),
    assetId: uuid('asset_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('notifications_tenant_created_idx').on(t.tenantId, t.createdAt),
    foreignKey({
      name: 'notifications_quote_fk',
      columns: [t.tenantId, t.quoteId],
      foreignColumns: [quotes.tenantId, quotes.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'notifications_invoice_fk',
      columns: [t.tenantId, t.invoiceId],
      foreignColumns: [invoices.tenantId, invoices.id],
    }).onDelete('cascade'),
    index('notifications_invoice_idx').on(t.invoiceId, t.kind, t.createdAt),
    foreignKey({
      name: 'notifications_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'notifications_lead_fk',
      columns: [t.tenantId, t.leadId],
      foreignColumns: [leads.tenantId, leads.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'notifications_asset_fk',
      columns: [t.tenantId, t.assetId],
      foreignColumns: [assets.tenantId, assets.id],
    }).onDelete('cascade'),
    tenantIsolation('notifications'),
  ],
)

/** Per member: notifications newer than `seenAt` count as unread. */
export const notificationCursors = pgTable(
  'notification_cursors',
  {
    tenantId: tenantId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] }), tenantIsolation('notification_cursors')],
)
