import { sql } from 'drizzle-orm'
import {
  boolean,
  date,
  index,
  numeric,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization } from './auth'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

export const planKey = pgEnum('plan_key', ['starter', 'pro', 'bisnis'])
export const billingCycle = pgEnum('billing_cycle', ['monthly', 'yearly'])
export const subscriptionInvoiceStatus = pgEnum('subscription_invoice_status', [
  'open',
  'paid',
  'void',
])

/**
 * A tenant's subscription to the platform, one row per tenant. Under RLS like
 * every tenant table: the billing job goes through the tenants one by one.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    tenantId: text('tenant_id')
      .primaryKey()
      .references(() => organization.id, { onDelete: 'cascade' }),
    /** Plan and cycle the next invoice is for. */
    plan: planKey('plan').notNull().default('pro'),
    cycle: billingCycle('cycle').notNull().default('monthly'),
    /** Add-ons the next invoice is for, e.g. `website`. */
    addons: text('addons').array().notNull().default(sql`'{}'::text[]`),
    /** Last day of the free trial (Pro features). */
    trialEndsOn: date('trial_ends_on', { mode: 'string' }).notNull(),
    /** Last day of the latest paid period, copied from the invoices for the platform list. */
    paidThrough: date('paid_through', { mode: 'string' }),
    /** No renewal invoices; access ends with the current period. */
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    /** Last reminder sent, `{access end}:{h7|h3|h0|read_only}`, so each goes out once. */
    lastReminder: text('last_reminder'),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    suspendReason: text('suspend_reason'),
    /** The tenant lets the platform's support team in until then. */
    supportAccessUntil: timestamp('support_access_until', { withTimezone: true }),
    ...timestamps(),
  },
  () => [tenantIsolation('subscriptions')],
)

/** Platform-wide running number for subscription invoices. */
export const subscriptionInvoiceSeq = pgSequence('subscription_invoice_seq')

const money = (name: string) => numeric(name, { precision: 15, scale: 2 }).notNull()

/** What the platform bills a tenant for one period of its subscription. */
export const subscriptionInvoices = pgTable(
  'subscription_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text('number')
      .notNull()
      .default(
        sql`('FBK-' || to_char(now() at time zone 'Asia/Jakarta', 'YYYYMM') || '-' || lpad(nextval('subscription_invoice_seq')::text, 5, '0'))`,
      ),
    plan: planKey('plan').notNull(),
    cycle: billingCycle('cycle').notNull(),
    /** Add-ons the period pays for. */
    addons: text('addons').array().notNull().default(sql`'{}'::text[]`),
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    subtotal: money('subtotal'),
    /** Unused days of the previous plan, taken off an upgrade. */
    credit: money('credit').default('0'),
    ppn: money('ppn'),
    total: money('total'),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: subscriptionInvoiceStatus('status').notNull().default('open'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    /** How it was paid, e.g. `xendit BCA` or `manual`. */
    paidVia: text('paid_via'),
    /** Payment link at the gateway, made when the tenant clicks Bayar. */
    gateway: text('gateway'),
    gatewayId: text('gateway_id'),
    paymentUrl: text('payment_url'),
    paymentExpiresAt: timestamp('payment_expires_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    unique('subscription_invoices_number_uq').on(t.number),
    unique('subscription_invoices_gateway_uq').on(t.gateway, t.gatewayId),
    index('subscription_invoices_tenant_idx').on(t.tenantId, t.status, t.periodEnd),
    tenantIsolation('subscription_invoices'),
  ],
)
