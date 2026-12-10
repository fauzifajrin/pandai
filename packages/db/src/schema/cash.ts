import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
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
import { files } from './files'
import { projects } from './projects'
import { purchaseOrders } from './purchases'
import { tenantId, tenantIsolation, timestamps } from './tenancy'
import { vendors } from './vendors'

const money = (name: string) => numeric(name, { precision: 15, scale: 2 })

export const cashAccountKind = pgEnum('cash_account_kind', ['cash', 'bank'])

/** Where money sits: petty cash, a bank account. The balance is derived from its transactions. */
export const cashAccounts = pgTable(
  'cash_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    kind: cashAccountKind('kind').notNull(),
    bankName: text('bank_name'),
    accountNumber: text('account_number'),
    /** Balance before the first recorded transaction, e.g. carried over from the old books. */
    openingBalance: money('opening_balance').notNull().default('0'),
    /** Its account in the tenant's accounting software, for the journal export. */
    accountCode: text('account_code'),
    position: integer('position').notNull().default(0),
    /** Hidden from pickers; its history stays. */
    archived: boolean('archived').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('cash_accounts_tenant_name_uq').on(t.tenantId, t.name),
    unique('cash_accounts_tenant_id_uq').on(t.tenantId, t.id),
    tenantIsolation('cash_accounts'),
  ],
)

export const cashDirection = pgEnum('cash_direction', ['in', 'out'])

/** Configurable categories, separate for money in and money out. */
export const cashCategories = pgTable(
  'cash_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    direction: cashDirection('direction').notNull(),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    /** The income or expense account it maps to in the tenant's accounting software. */
    accountCode: text('account_code'),
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cash_categories_tenant_name_uq').on(t.tenantId, t.direction, t.name),
    unique('cash_categories_tenant_id_uq').on(t.tenantId, t.id),
    tenantIsolation('cash_categories'),
  ],
)

/** One Excel upload, so a wrong import can be undone as a whole. */
export const cashImports = pgTable(
  'cash_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    accountId: uuid('account_id').notNull(),
    fileName: text('file_name').notNull(),
    rowCount: integer('row_count').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('cash_imports_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'cash_imports_account_fk',
      columns: [t.tenantId, t.accountId],
      foreignColumns: [cashAccounts.tenantId, cashAccounts.id],
    }).onDelete('cascade'),
    tenantIsolation('cash_imports'),
  ],
)

/** What a project cost was spent on: material, upah, subkon, lain-lain. */
export const projectCostType = pgEnum('project_cost_type', [
  'material',
  'labor',
  'subcontract',
  'other',
])

export const cashSource = pgEnum('cash_source', ['manual', 'transfer', 'import', 'invoice_payment'])

/** Money in or out of one account. A transfer is a pair sharing `transferId`. */
export const cashTransactions = pgTable(
  'cash_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    accountId: uuid('account_id').notNull(),
    date: date('date').notNull(),
    direction: cashDirection('direction').notNull(),
    amount: money('amount').notNull(),
    description: text('description').notNull(),
    /** Null only for transfers. */
    categoryId: uuid('category_id'),
    projectId: uuid('project_id'),
    /** Set for money spent on a project. */
    costType: projectCostType('cost_type'),
    receiptFileId: uuid('receipt_file_id'),
    /** Who was paid, for money out. */
    vendorId: uuid('vendor_id'),
    /** The purchase order this money out pays for. */
    purchaseOrderId: uuid('purchase_order_id'),
    source: cashSource('source').notNull().default('manual'),
    transferId: uuid('transfer_id'),
    importId: uuid('import_id'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    unique('cash_transactions_tenant_id_uq').on(t.tenantId, t.id),
    index('cash_transactions_account_date_idx').on(t.tenantId, t.accountId, t.date),
    index('cash_transactions_date_idx').on(t.tenantId, t.date),
    index('cash_transactions_project_idx').on(t.tenantId, t.projectId),
    index('cash_transactions_transfer_idx').on(t.transferId),
    index('cash_transactions_import_idx').on(t.importId),
    index('cash_transactions_vendor_idx').on(t.tenantId, t.vendorId),
    check('cash_transactions_amount_positive', sql`${t.amount} > 0`),
    check(
      'cash_transactions_cost_type_needs_project',
      sql`${t.costType} is null or (${t.projectId} is not null and ${t.direction} = 'out')`,
    ),
    check(
      'cash_transactions_category_unless_transfer',
      sql`(${t.transferId} is null) = (${t.categoryId} is not null)`,
    ),
    foreignKey({
      name: 'cash_transactions_account_fk',
      columns: [t.tenantId, t.accountId],
      foreignColumns: [cashAccounts.tenantId, cashAccounts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'cash_transactions_category_fk',
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [cashCategories.tenantId, cashCategories.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'cash_transactions_project_fk',
      columns: [t.tenantId, t.projectId],
      foreignColumns: [projects.tenantId, projects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'cash_transactions_vendor_fk',
      columns: [t.tenantId, t.vendorId],
      foreignColumns: [vendors.tenantId, vendors.id],
      // Vendors with history are deactivated, not deleted.
    }).onDelete('restrict'),
    foreignKey({
      name: 'cash_transactions_purchase_fk',
      columns: [t.tenantId, t.purchaseOrderId],
      foreignColumns: [purchaseOrders.tenantId, purchaseOrders.id],
    }).onDelete('restrict'),
    index('cash_transactions_purchase_idx').on(t.tenantId, t.purchaseOrderId),
    foreignKey({
      name: 'cash_transactions_receipt_fk',
      columns: [t.tenantId, t.receiptFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    foreignKey({
      name: 'cash_transactions_import_fk',
      columns: [t.tenantId, t.importId],
      foreignColumns: [cashImports.tenantId, cashImports.id],
    }).onDelete('cascade'),
    tenantIsolation('cash_transactions'),
  ],
)
