import { index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { tenantId, tenantIsolation } from './tenancy'

/**
 * Who has used their one free trial. Kept per user and not tied to the
 * organization, so deleting the first business doesn't give a new trial.
 * Not a tenant table: it is read before any tenant exists.
 */
export const trialClaims = pgTable('trial_claims', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  /** The business that got the trial; it may since have been deleted. */
  organizationId: text('organization_id').notNull(),
  claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Emails a tenant sent through the platform's sender, for the rate limits that
 * keep it from being used to send spam.
 */
export const emailSends = pgTable(
  'email_sends',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** Addresses in To and Cc. */
    recipients: integer('recipients').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('email_sends_tenant_created_idx').on(t.tenantId, t.createdAt),
    tenantIsolation('email_sends'),
  ],
)
