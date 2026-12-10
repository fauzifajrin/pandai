import { sql } from 'drizzle-orm'
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { cashAccounts, cashTransactions } from './cash'
import { customers } from './customers'
import { files } from './files'
import { basts } from './handovers'
import { projects, projectTerms } from './projects'
import { type CustomerSnapshot, quotes } from './quotes'
import { taxMode } from './settings'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

const money = (name: string) => numeric(name, { precision: 15, scale: 2 }).notNull()
const percent = (name: string) => numeric(name, { precision: 5, scale: 2 }).notNull().default('0')

/**
 * `term`: one termin of a project. `retention`: the retention held back on a
 * project's termin invoices, billed after the maintenance period.
 * `regular`: from a quote, or typed in by hand.
 */
export const invoiceKind = pgEnum('invoice_kind', ['term', 'retention', 'regular'])

/** "Jatuh tempo" is not stored: it is sent/partial past the due date, worked out when read. */
export const invoiceStatus = pgEnum('invoice_status', [
  'draft',
  'sent',
  'partial',
  'paid',
  'cancelled',
])

/** Income tax the customer withholds from a payment: PPh 23, or PPh final 4(2) for construction. */
export const withholdingKind = pgEnum('withholding_kind', ['none', 'pph23', 'pph4_2'])

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    number: text('number').notNull(),
    kind: invoiceKind('kind').notNull(),
    status: invoiceStatus('status').notNull().default('draft'),
    customerId: uuid('customer_id').notNull(),
    customerSnapshot: jsonb('customer_snapshot').$type<CustomerSnapshot>().notNull(),
    attention: text('attention'),
    subject: text('subject').notNull(),
    issueDate: date('issue_date').notNull(),
    dueDate: date('due_date').notNull(),
    projectId: uuid('project_id'),
    /** Null for a termin invoice only when it was cancelled and its termin removed later. */
    termId: uuid('term_id'),
    quoteId: uuid('quote_id'),
    /** Signed BAST sent along with the invoice, required by some termin. */
    bastId: uuid('bast_id'),
    /** Printed under "Catatan". */
    notes: text('notes'),
    taxMode: taxMode('tax_mode').notNull(),
    /** PPN rate in force on the issue date, from `tax_rates`. */
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull(),
    subtotal: money('subtotal'),
    discount: money('discount'),
    taxBase: money('tax_base'),
    tax: money('tax'),
    total: money('total'),
    /** Share of the subtotal held back until the maintenance period ends. */
    retentionPercent: percent('retention_percent'),
    retention: money('retention').default('0'),
    /** What the customer pays now: total − retention. */
    amountDue: money('amount_due'),
    /** Settled so far: money received plus tax the customer withheld. */
    paidAmount: money('paid_amount').default('0'),
    /** Nomor faktur pajak (NSFP) from Coretax, typed in after the faktur is approved. */
    taxInvoiceNumber: text('tax_invoice_number'),
    taxInvoiceDate: date('tax_invoice_date'),
    /** Last put in a Coretax import file (XML). */
    taxExportedAt: timestamp('tax_exported_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    paidAt: date('paid_at'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('invoices_tenant_number_uq').on(t.tenantId, t.number),
    unique('invoices_tenant_id_uq').on(t.tenantId, t.id),
    index('invoices_tenant_status_due_idx').on(t.tenantId, t.status, t.dueDate),
    index('invoices_customer_idx').on(t.customerId),
    index('invoices_project_idx').on(t.tenantId, t.projectId),
    // One live invoice per termin and per quote; a cancelled one doesn't count.
    uniqueIndex('invoices_tenant_term_uq')
      .on(t.tenantId, t.termId)
      .where(sql`${t.status} <> 'cancelled' and ${t.termId} is not null`),
    uniqueIndex('invoices_tenant_quote_uq')
      .on(t.tenantId, t.quoteId)
      .where(sql`${t.status} <> 'cancelled' and ${t.quoteId} is not null`),
    check('invoices_retention_range', sql`${t.retention} >= 0 and ${t.retention} <= ${t.subtotal}`),
    check('invoices_paid_range', sql`${t.paidAmount} >= 0 and ${t.paidAmount} <= ${t.amountDue}`),
    check('invoices_project_kinds', sql`${t.kind} = 'regular' or ${t.projectId} is not null`),
    check('invoices_due_after_issue', sql`${t.dueDate} >= ${t.issueDate}`),
    foreignKey({
      name: 'invoices_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'invoices_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'invoices_term_fk',
      columns: [t.tenantId, t.termId],
      foreignColumns: [projectTerms.tenantId, projectTerms.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'invoices_quote_fk',
      columns: [t.tenantId, t.quoteId],
      foreignColumns: [quotes.tenantId, quotes.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'invoices_bast_fk',
      columns: [t.tenantId, t.bastId],
      foreignColumns: [basts.tenantId, basts.id],
    }).onDelete('restrict'),
    tenantIsolation('invoices'),
  ],
)

export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    invoiceId: uuid('invoice_id').notNull(),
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
    index('invoice_items_invoice_idx').on(t.invoiceId, t.position),
    foreignKey({
      name: 'invoice_items_invoice_fk',
      columns: [t.tenantId, t.invoiceId],
      foreignColumns: [invoices.tenantId, invoices.id],
    }).onDelete('cascade'),
    tenantIsolation('invoice_items'),
  ],
)

/**
 * A payment on an invoice. Each one gets a kwitansi number and books the money
 * received as cash in (`cash_transactions`, source `invoice_payment`).
 * Settled amount = `amount` + `withholding_amount`.
 */
export const invoicePayments = pgTable(
  'invoice_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    invoiceId: uuid('invoice_id').notNull(),
    receiptNumber: text('receipt_number').notNull(),
    date: date('date').notNull(),
    /** Money received in the account. */
    amount: money('amount'),
    withholdingKind: withholdingKind('withholding_kind').notNull().default('none'),
    withholdingRate: percent('withholding_rate'),
    withholdingBase: money('withholding_base').default('0'),
    withholdingAmount: money('withholding_amount').default('0'),
    /** Bukti potong from the customer. */
    withholdingSlipFileId: uuid('withholding_slip_file_id'),
    accountId: uuid('account_id').notNull(),
    cashTransactionId: uuid('cash_transaction_id').notNull(),
    reference: text('reference'),
    notes: text('notes'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invoice_payments_tenant_receipt_uq').on(t.tenantId, t.receiptNumber),
    uniqueIndex('invoice_payments_cash_uq').on(t.cashTransactionId),
    index('invoice_payments_invoice_idx').on(t.invoiceId, t.date),
    check('invoice_payments_amount_positive', sql`${t.amount} > 0`),
    check(
      'invoice_payments_withholding',
      sql`${t.withholdingAmount} >= 0 and (${t.withholdingKind} <> 'none' or ${t.withholdingAmount} = 0)`,
    ),
    foreignKey({
      name: 'invoice_payments_invoice_fk',
      columns: [t.tenantId, t.invoiceId],
      foreignColumns: [invoices.tenantId, invoices.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'invoice_payments_account_fk',
      columns: [t.tenantId, t.accountId],
      foreignColumns: [cashAccounts.tenantId, cashAccounts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'invoice_payments_cash_fk',
      columns: [t.tenantId, t.cashTransactionId],
      foreignColumns: [cashTransactions.tenantId, cashTransactions.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'invoice_payments_slip_fk',
      columns: [t.tenantId, t.withholdingSlipFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    tenantIsolation('invoice_payments'),
  ],
)

/**
 * Tax rates with the date they take effect, shared by every tenant and
 * maintained by migrations, so a rate change is data, not code. Codes:
 * `ppn`, `pph23`, `pph4_2_small`, `pph4_2_medium_large`, `pph4_2_uncertified`.
 */
export const taxRates = pgTable(
  'tax_rates',
  {
    code: text('code').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    rate: numeric('rate', { precision: 5, scale: 2 }).notNull(),
    /** Legal basis, shown next to the rate. */
    basis: text('basis').notNull(),
  },
  (t) => [primaryKey({ columns: [t.code, t.effectiveFrom] })],
)
