import {
  date,
  foreignKey,
  index,
  integer,
  jsonb,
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
import { estimateVersions } from './costing'
import { customers } from './customers'
import { taxMode } from './settings'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

const money = (name: string) => numeric(name, { precision: 15, scale: 2 }).notNull()

/** `superseded`: replaced by a newer revision with the same base number. */
export const quoteStatus = pgEnum('quote_status', [
  'draft',
  'sent',
  'accepted',
  'rejected',
  'cancelled',
  'superseded',
])

/** Who recorded the accept/reject: a staff member in the app, or the customer through the public link. */
export const quoteDecisionSource = pgEnum('quote_decision_source', ['staff', 'customer'])

/** Customer details frozen on the document, so later edits to the customer don't change it. */
export type CustomerSnapshot = {
  name: string
  phone: string | null
  email: string | null
  address: string | null
  npwp: string | null
  /** Missing on documents made before the PKP flag existed. */
  pkp?: boolean
}

export const quotes = pgTable(
  'quotes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    baseNumber: text('base_number').notNull(),
    revision: integer('revision').notNull().default(0),
    status: quoteStatus('status').notNull().default('draft'),
    customerId: uuid('customer_id').notNull(),
    customerSnapshot: jsonb('customer_snapshot').$type<CustomerSnapshot>().notNull(),
    attention: text('attention'),
    /** The HPP estimate version this quote was priced from. Never shown to the customer. */
    estimateVersionId: uuid('estimate_version_id'),
    subject: text('subject').notNull(),
    issueDate: date('issue_date').notNull(),
    validUntil: date('valid_until').notNull(),
    paymentTerms: text('payment_terms'),
    terms: text('terms'),
    /** Internal only, never printed. */
    notes: text('notes'),
    taxMode: taxMode('tax_mode').notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull(),
    subtotal: money('subtotal'),
    discount: money('discount'),
    taxBase: money('tax_base'),
    tax: money('tax'),
    total: money('total'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionSource: quoteDecisionSource('decision_source'),
    /** Name typed by the customer, or the staff member's name. */
    decidedByName: text('decided_by_name'),
    decisionNote: text('decision_note'),
    /** First time the customer opened this revision through the public link. */
    customerViewedAt: timestamp('customer_viewed_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('quotes_tenant_number_uq').on(t.tenantId, t.baseNumber, t.revision),
    unique('quotes_tenant_id_uq').on(t.tenantId, t.id),
    index('quotes_tenant_status_idx').on(t.tenantId, t.status, t.issueDate),
    index('quotes_customer_id_idx').on(t.customerId),
    // Same-tenant guarantee: a quote can only point at a customer of its own tenant.
    foreignKey({
      name: 'quotes_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'quotes_estimate_version_fk',
      columns: [t.tenantId, t.estimateVersionId],
      foreignColumns: [estimateVersions.tenantId, estimateVersions.id],
    }).onDelete('restrict'),
    index('quotes_estimate_version_idx').on(t.estimateVersionId),
    tenantIsolation('quotes'),
  ],
)

export const quoteItems = pgTable(
  'quote_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    quoteId: uuid('quote_id').notNull(),
    position: integer('position').notNull(),
    description: text('description').notNull(),
    details: text('details'),
    qty: numeric('qty', { precision: 14, scale: 3 }).notNull(),
    unit: text('unit').notNull(),
    unitPrice: money('unit_price'),
    discount: money('discount').default('0'),
    amount: money('amount'),
  },
  (t) => [
    index('quote_items_quote_id_idx').on(t.quoteId, t.position),
    unique('quote_items_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'quote_items_quote_fk',
      columns: [t.tenantId, t.quoteId],
      foreignColumns: [quotes.tenantId, quotes.id],
    }).onDelete('cascade'),
    tenantIsolation('quote_items'),
  ],
)

/**
 * Public link a customer uses to view and answer a quote without an account.
 * One link per base number: it always shows the newest revision that was sent.
 * The token is the secret. Without a tenant set, RLS hides every row, so a
 * token is resolved through the `resolve_quote_link` SQL function (0004).
 */
export const quoteLinks = pgTable(
  'quote_links',
  {
    token: text('token').primaryKey(),
    tenantId: tenantId(),
    baseNumber: text('base_number').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    viewCount: integer('view_count').notNull().default(0),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
    /** The last email that carried the link, shown next to it. */
    lastEmailedAt: timestamp('last_emailed_at', { withTimezone: true }),
    lastEmailedTo: text('last_emailed_to'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('quote_links_tenant_base_uq').on(t.tenantId, t.baseNumber),
    tenantIsolation('quote_links'),
  ],
)
