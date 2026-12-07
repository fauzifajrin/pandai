import { sql } from 'drizzle-orm'
import { pgPolicy, text, timestamp } from 'drizzle-orm/pg-core'
import { organization } from './auth'

/** The tenant id of the current transaction, set by `withTenant`. NULL when unset. */
export const currentTenant = sql`current_setting('app.tenant_id', true)`

/**
 * `tenant_id` column for every business table. It defaults to the current
 * transaction's tenant, so inserts never pass it by hand.
 */
export const tenantId = () =>
  text('tenant_id')
    .notNull()
    .default(currentTenant)
    .references(() => organization.id, { onDelete: 'cascade' })

/**
 * Row-Level Security policy: a row is visible and writable only inside a
 * transaction whose `app.tenant_id` equals the row's `tenant_id`.
 * Without a tenant set, nothing is visible.
 */
export const tenantIsolation = (table: string) =>
  pgPolicy(`${table}_tenant_isolation`, {
    as: 'permissive',
    for: 'all',
    to: 'public',
    using: sql`tenant_id = ${currentTenant}`,
    withCheck: sql`tenant_id = ${currentTenant}`,
  })

export const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})
