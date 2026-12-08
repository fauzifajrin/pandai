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
import { user } from './auth'
import { quotes } from './quotes'
import { tenantId, tenantIsolation } from './tenancy'

export const notificationKind = pgEnum('notification_kind', [
  'quote_viewed',
  'quote_accepted',
  'quote_rejected',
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
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('notifications_tenant_created_idx').on(t.tenantId, t.createdAt),
    foreignKey({
      name: 'notifications_quote_fk',
      columns: [t.tenantId, t.quoteId],
      foreignColumns: [quotes.tenantId, quotes.id],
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
