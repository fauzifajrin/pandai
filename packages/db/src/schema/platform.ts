import { pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { organization, session, user } from './auth'

/**
 * People who run the platform: they see every tenant's subscription and can
 * suspend a tenant. Granted from the server (`pnpm --filter @fabrikasi/api
 * platform-admin <email>`), never from the app.
 */
export const platformAdmins = pgTable('platform_admins', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * A platform admin working inside a tenant, with the tenant's permission
 * (`subscriptions.support_access_until`). Ends when that permission ends, the
 * admin leaves, or the sign-in session ends.
 */
export const supportSessions = pgTable('support_sessions', {
  sessionId: text('session_id')
    .primaryKey()
    .references(() => session.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  adminUserId: text('admin_user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
})
