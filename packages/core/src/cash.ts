import { randomUUID } from 'node:crypto'
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  max,
  ne,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { defaultCashCategories, guessCategoryName, otherCategoryName } from './cashbook'
import { DomainError } from './errors'
import { assertFileKind, fileSummary } from './files'
import { todayIn } from './numbering'
import { comparedPeriod, parsePeriod } from './periods'
import type {
  CashAccountData,
  CashCategoryData,
  CashDirection,
  CashImportData,
  CashListQuery,
  CashTransactionData,
  CashTransferData,
  ProjectCostType,
} from './schemas'
import { projectStockCost } from './stock'
import { usableVendor } from './vendors'

const {
  cashAccounts,
  cashCategories,
  cashImports,
  cashTransactions,
  invoicePayments,
  invoices,
  projects,
  purchaseOrders,
  user,
  vendors,
} = schema

type Actor = { userId: string }

const signed = sql<string>`case when ${cashTransactions.direction} = 'in' then ${cashTransactions.amount} else -${cashTransactions.amount} end`
const money = (value: SQL) => sql<string>`(${value})::numeric(15,2)::text`
const sumSigned = money(sql`coalesce(sum(${signed}), 0)`)

/**
 * "All accounts" means the open ones: an archived account is out of the
 * picture, its balance and its history alike, like it is on the account chips.
 */
export const inOpenAccount = sql`${cashTransactions.accountId} in (select id from cash_accounts where not archived)`

/**
 * Money in or out of the open accounts together: a transfer between two of
 * them only moves it around, one to or from an archived account does not.
 */
export const movesOpenMoney = sql`(${cashTransactions.transferId} is null or exists (
  select 1 from cash_transactions other_side
  join cash_accounts other_account on other_account.id = other_side.account_id
  where other_side.transfer_id = ${cashTransactions.transferId}
    and other_side.id <> ${cashTransactions.id}
    and other_account.archived))`

/** Gives a new tenant the default categories and one petty-cash account. */
export async function ensureCashSetup(tx: Tx) {
  const [category] = await tx.select({ id: cashCategories.id }).from(cashCategories).limit(1)
  if (!category) {
    await tx
      .insert(cashCategories)
      .values(
        (['in', 'out'] as const).flatMap((direction) =>
          defaultCashCategories[direction].map((c, position) => ({
            direction,
            name: c.name,
            position,
          })),
        ),
      )
      .onConflictDoNothing()
  }
  const [account] = await tx.select({ id: cashAccounts.id }).from(cashAccounts).limit(1)
  if (!account) {
    await tx.insert(cashAccounts).values({ name: 'Kas kecil', kind: 'cash' }).onConflictDoNothing()
  }
}

// ── Accounts ──

/** Accounts with their current balance. Without `withBalance`, names only (for field staff). */
export async function listCashAccounts(tx: Tx, { withBalance = true } = {}) {
  await ensureCashSetup(tx)
  const movement = tx
    .select({
      accountId: cashTransactions.accountId,
      total: sql<string>`sum(${signed})`.as('total'),
      transactions: count().as('transactions'),
    })
    .from(cashTransactions)
    .groupBy(cashTransactions.accountId)
    .as('movement')
  const rows = await tx
    .select({
      id: cashAccounts.id,
      name: cashAccounts.name,
      kind: cashAccounts.kind,
      bankName: cashAccounts.bankName,
      accountNumber: cashAccounts.accountNumber,
      openingBalance: cashAccounts.openingBalance,
      archived: cashAccounts.archived,
      balance: money(sql`${cashAccounts.openingBalance} + coalesce(${movement.total}, 0)`),
      transactions: sql<number>`coalesce(${movement.transactions}, 0)::int`,
    })
    .from(cashAccounts)
    .leftJoin(movement, eq(movement.accountId, cashAccounts.id))
    .orderBy(asc(cashAccounts.archived), asc(cashAccounts.position), asc(cashAccounts.name))
  if (withBalance) return rows
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    kind: a.kind,
    archived: a.archived,
    bankName: null,
    accountNumber: null,
    openingBalance: null,
    balance: null,
    transactions: null,
  }))
}

async function assertAccountName(tx: Tx, name: string, exceptId?: string) {
  const [taken] = await tx
    .select({ id: cashAccounts.id })
    .from(cashAccounts)
    .where(
      and(
        sql`lower(${cashAccounts.name}) = lower(${name})`,
        exceptId ? ne(cashAccounts.id, exceptId) : undefined,
      ),
    )
  if (taken) throw new DomainError('invalid_input', `Akun "${name}" sudah ada`)
}

export async function createCashAccount(tx: Tx, data: CashAccountData) {
  await assertAccountName(tx, data.name)
  const [last] = await tx.select({ position: max(cashAccounts.position) }).from(cashAccounts)
  const [row] = await tx
    .insert(cashAccounts)
    .values({ ...data, position: (last?.position ?? -1) + 1 })
    .returning({ id: cashAccounts.id })
  if (!row) throw new Error('createCashAccount: insert returned no row')
  return row
}

export async function updateCashAccount(tx: Tx, id: string, data: CashAccountData) {
  await assertAccountName(tx, data.name, id)
  const [row] = await tx
    .update(cashAccounts)
    .set(data)
    .where(eq(cashAccounts.id, id))
    .returning({ id: cashAccounts.id })
  if (!row) throw new DomainError('not_found', 'Akun tidak ditemukan')
  return row
}

export async function deleteCashAccount(tx: Tx, id: string) {
  const [used] = await tx
    .select({ id: cashTransactions.id })
    .from(cashTransactions)
    .where(eq(cashTransactions.accountId, id))
    .limit(1)
  if (used) {
    throw new DomainError(
      'invalid_state',
      'Akun ini sudah punya transaksi. Arsipkan saja supaya riwayatnya tetap ada.',
    )
  }
  const [row] = await tx
    .delete(cashAccounts)
    .where(eq(cashAccounts.id, id))
    .returning({ id: cashAccounts.id })
  if (!row) throw new DomainError('not_found', 'Akun tidak ditemukan')
}

export async function usableAccount(tx: Tx, id: string, unlessCurrent?: string) {
  const [account] = await tx.select().from(cashAccounts).where(eq(cashAccounts.id, id))
  if (!account) throw new DomainError('invalid_input', 'Akun tidak ditemukan')
  if (account.archived && id !== unlessCurrent) {
    throw new DomainError('invalid_input', `Akun "${account.name}" sudah diarsipkan`)
  }
  return account
}

// ── Categories ──

export async function listCashCategories(tx: Tx) {
  await ensureCashSetup(tx)
  const usage = tx
    .select({ categoryId: cashTransactions.categoryId, used: count().as('used') })
    .from(cashTransactions)
    .groupBy(cashTransactions.categoryId)
    .as('usage')
  return tx
    .select({
      id: cashCategories.id,
      direction: cashCategories.direction,
      name: cashCategories.name,
      archived: cashCategories.archived,
      transactions: sql<number>`coalesce(${usage.used}, 0)::int`,
    })
    .from(cashCategories)
    .leftJoin(usage, eq(usage.categoryId, cashCategories.id))
    .orderBy(
      asc(cashCategories.direction),
      asc(cashCategories.archived),
      asc(cashCategories.position),
      asc(cashCategories.name),
    )
}

async function assertCategoryName(
  tx: Tx,
  direction: CashDirection,
  name: string,
  exceptId?: string,
) {
  const [taken] = await tx
    .select({ id: cashCategories.id })
    .from(cashCategories)
    .where(
      and(
        eq(cashCategories.direction, direction),
        sql`lower(${cashCategories.name}) = lower(${name})`,
        exceptId ? ne(cashCategories.id, exceptId) : undefined,
      ),
    )
  if (taken) throw new DomainError('invalid_input', `Kategori "${name}" sudah ada`)
}

export async function createCashCategory(tx: Tx, data: CashCategoryData) {
  await assertCategoryName(tx, data.direction, data.name)
  const [last] = await tx
    .select({ position: max(cashCategories.position) })
    .from(cashCategories)
    .where(eq(cashCategories.direction, data.direction))
  const [row] = await tx
    .insert(cashCategories)
    .values({ ...data, position: (last?.position ?? -1) + 1 })
    .returning({ id: cashCategories.id })
  if (!row) throw new Error('createCashCategory: insert returned no row')
  return row
}

/** Renames or archives a category. Its direction stays, so past transactions keep matching. */
export async function updateCashCategory(tx: Tx, id: string, data: CashCategoryData) {
  const [current] = await tx.select().from(cashCategories).where(eq(cashCategories.id, id))
  if (!current) throw new DomainError('not_found', 'Kategori tidak ditemukan')
  await assertCategoryName(tx, current.direction, data.name, id)
  await tx
    .update(cashCategories)
    .set({ name: data.name, archived: data.archived })
    .where(eq(cashCategories.id, id))
  return { id }
}

export async function deleteCashCategory(tx: Tx, id: string) {
  const [used] = await tx
    .select({ id: cashTransactions.id })
    .from(cashTransactions)
    .where(eq(cashTransactions.categoryId, id))
    .limit(1)
  if (used) {
    throw new DomainError('invalid_state', 'Kategori ini sudah dipakai. Arsipkan saja.')
  }
  const [row] = await tx
    .delete(cashCategories)
    .where(eq(cashCategories.id, id))
    .returning({ id: cashCategories.id })
  if (!row) throw new DomainError('not_found', 'Kategori tidak ditemukan')
}

async function usableCategory(
  tx: Tx,
  id: string,
  direction: CashDirection,
  unlessCurrent?: string | null,
) {
  const [category] = await tx.select().from(cashCategories).where(eq(cashCategories.id, id))
  if (!category) throw new DomainError('invalid_input', 'Kategori tidak ditemukan')
  if (category.direction !== direction) {
    throw new DomainError(
      'invalid_input',
      `Kategori "${category.name}" untuk uang ${category.direction === 'in' ? 'masuk' : 'keluar'}`,
    )
  }
  if (category.archived && id !== unlessCurrent) {
    throw new DomainError('invalid_input', `Kategori "${category.name}" sudah diarsipkan`)
  }
  return category
}

// ── Transactions ──

const counterpart = alias(cashTransactions, 'counterpart')
const counterpartAccount = alias(cashAccounts, 'counterpart_account')

const transactionColumns = {
  id: cashTransactions.id,
  date: cashTransactions.date,
  direction: cashTransactions.direction,
  amount: cashTransactions.amount,
  description: cashTransactions.description,
  account: { id: cashAccounts.id, name: cashAccounts.name },
  categoryId: cashTransactions.categoryId,
  categoryName: cashCategories.name,
  projectId: cashTransactions.projectId,
  projectNumber: projects.number,
  projectName: projects.name,
  costType: cashTransactions.costType,
  receiptFileId: cashTransactions.receiptFileId,
  vendorId: cashTransactions.vendorId,
  vendorName: vendors.name,
  source: cashTransactions.source,
  transferId: cashTransactions.transferId,
  /** The other account of a transfer. */
  transferAccountName: counterpartAccount.name,
  transferAccountArchived: counterpartAccount.archived,
  importId: cashTransactions.importId,
  createdBy: cashTransactions.createdBy,
  createdByName: user.name,
  createdAt: cashTransactions.createdAt,
}

function transactionQuery(tx: Tx) {
  return tx
    .select(transactionColumns)
    .from(cashTransactions)
    .innerJoin(cashAccounts, eq(cashAccounts.id, cashTransactions.accountId))
    .leftJoin(cashCategories, eq(cashCategories.id, cashTransactions.categoryId))
    .leftJoin(projects, eq(projects.id, cashTransactions.projectId))
    .leftJoin(vendors, eq(vendors.id, cashTransactions.vendorId))
    .leftJoin(user, eq(user.id, cashTransactions.createdBy))
    .leftJoin(
      counterpart,
      and(
        eq(counterpart.transferId, cashTransactions.transferId),
        ne(counterpart.id, cashTransactions.id),
      ),
    )
    .leftJoin(counterpartAccount, eq(counterpartAccount.id, counterpart.accountId))
}

function shape<
  T extends {
    categoryId: string | null
    categoryName: string | null
    projectId: string | null
    projectNumber: string | null
    projectName: string | null
    vendorId: string | null
    vendorName: string | null
  },
>(row: T) {
  const { categoryId, categoryName, projectId, projectNumber, projectName, vendorName, ...rest } =
    row
  return {
    ...rest,
    vendor: rest.vendorId ? { id: rest.vendorId, name: vendorName ?? '' } : null,
    category: categoryId ? { id: categoryId, name: categoryName ?? '' } : null,
    project: projectId
      ? { id: projectId, number: projectNumber ?? '', name: projectName ?? '' }
      : null,
  }
}

/**
 * The cash book for a month, quarter or year (or a project's whole history), newest first.
 * For a whole account the rows carry a running balance and the period an
 * opening and closing balance. `createdBy` limits it to one person's entries,
 * without balances. Rows marked `internal` are transfers between accounts in
 * view, left out of the money in and out.
 */
export async function listCashTransactions(
  tx: Tx,
  query: CashListQuery,
  { createdBy }: { createdBy?: string } = {},
) {
  const today = todayIn()
  const key =
    query.period ?? query.month ?? (query.project || query.vendor ? null : today.slice(0, 7))
  const period = parsePeriod(key)
  // A project's, a vendor's or a person's entries are theirs whatever account
  // paid them; the book of all accounts covers the open ones.
  const openAccounts = !query.account && !query.project && !query.vendor && !createdBy
  const filters = and(
    query.account ? eq(cashTransactions.accountId, query.account) : undefined,
    openAccounts ? inOpenAccount : undefined,
    query.project ? eq(cashTransactions.projectId, query.project) : undefined,
    query.category ? eq(cashTransactions.categoryId, query.category) : undefined,
    query.vendor ? eq(cashTransactions.vendorId, query.vendor) : undefined,
    createdBy ? eq(cashTransactions.createdBy, createdBy) : undefined,
  )
  const rows = (
    await transactionQuery(tx)
      .where(
        and(
          filters,
          period ? gte(cashTransactions.date, period.from) : undefined,
          period ? lte(cashTransactions.date, period.to) : undefined,
        ),
      )
      .orderBy(
        desc(cashTransactions.date),
        desc(cashTransactions.createdAt),
        desc(cashTransactions.id),
      )
  ).map(({ transferAccountArchived, ...row }) => ({
    ...shape(row),
    // Moving money between own accounts in view isn't income or spending.
    internal:
      row.transferId !== null && !query.account && !(openAccounts && transferAccountArchived),
  }))

  const counted = rows.filter((r) => !r.internal)
  const total = (direction: CashDirection) =>
    counted
      .filter((r) => r.direction === direction)
      .reduce((sum, r) => sum.plus(r.amount), new Decimal(0))
  const totalIn = total('in')
  const totalOut = total('out')

  let previous: {
    key: string
    from: string
    to: string
    totalIn: string
    totalOut: string
  } | null = null
  if (period) {
    const { key: priorKey, from, to } = comparedPeriod(period, today)
    const compared = { key: priorKey, from, to }
    const sumOf = (direction: CashDirection) =>
      money(
        sql`coalesce(sum(${cashTransactions.amount}) filter (where ${cashTransactions.direction} = ${direction}), 0)`,
      )
    const [before] = await tx
      .select({ totalIn: sumOf('in'), totalOut: sumOf('out') })
      .from(cashTransactions)
      .where(
        and(
          filters,
          gte(cashTransactions.date, compared.from),
          lte(cashTransactions.date, compared.to),
          query.account
            ? undefined
            : openAccounts
              ? movesOpenMoney
              : isNull(cashTransactions.transferId),
        ),
      )
    previous = {
      ...compared,
      totalIn: before?.totalIn ?? '0.00',
      totalOut: before?.totalOut ?? '0.00',
    }
  }

  // Balances only make sense for whole accounts over a period.
  const withBalance = period && !query.project && !query.category && !query.vendor && !createdBy
  let opening: Decimal | null = null
  if (withBalance) {
    const [base] = await tx
      .select({ total: money(sql`coalesce(sum(${cashAccounts.openingBalance}), 0)`) })
      .from(cashAccounts)
      .where(query.account ? eq(cashAccounts.id, query.account) : eq(cashAccounts.archived, false))
    const [before] = await tx
      .select({ total: sumSigned })
      .from(cashTransactions)
      .where(
        and(
          query.account ? eq(cashTransactions.accountId, query.account) : inOpenAccount,
          lt(cashTransactions.date, period.from),
        ),
      )
    opening = new Decimal(base?.total ?? 0).plus(before?.total ?? 0)
  }

  // Running balance per row, oldest first, for one account.
  const balances = new Map<string, string>()
  if (opening && query.account) {
    let running = opening
    for (const row of [...rows].reverse()) {
      running = running.plus(row.direction === 'in' ? row.amount : new Decimal(row.amount).neg())
      balances.set(row.id, running.toFixed(2))
    }
  }

  return {
    period,
    summary: {
      totalIn: totalIn.toFixed(2),
      totalOut: totalOut.toFixed(2),
      opening: opening?.toFixed(2) ?? null,
      // Transfers between open accounts cancel out, so the closing balance counts every row.
      closing:
        opening
          ?.plus(
            rows.reduce(
              (sum, r) => sum.plus(r.direction === 'in' ? r.amount : new Decimal(r.amount).neg()),
              new Decimal(0),
            ),
          )
          .toFixed(2) ?? null,
      previous,
    },
    rows: rows.map((r) => ({ ...r, balance: balances.get(r.id) ?? null })),
  }
}

export async function getCashTransaction(tx: Tx, id: string) {
  const [row] = await transactionQuery(tx).where(eq(cashTransactions.id, id))
  if (!row) throw new DomainError('not_found', 'Transaksi tidak ditemukan')
  const [invoice] =
    row.source === 'invoice_payment'
      ? await tx
          .select({ id: invoices.id, number: invoices.number })
          .from(invoicePayments)
          .innerJoin(invoices, eq(invoices.id, invoicePayments.invoiceId))
          .where(eq(invoicePayments.cashTransactionId, id))
      : []
  return {
    ...shape(row),
    receiptFile: await fileSummary(tx, row.receiptFileId),
    invoice: invoice ?? null,
  }
}

async function assertProject(tx: Tx, projectId: string | null) {
  if (!projectId) return
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId))
  if (!project) throw new DomainError('invalid_input', 'Proyek tidak ditemukan')
}

export async function createCashTransaction(tx: Tx, data: CashTransactionData, actor: Actor) {
  await usableAccount(tx, data.accountId)
  await usableCategory(tx, data.categoryId, data.direction)
  await assertProject(tx, data.projectId)
  await usableVendor(tx, data.vendorId)
  await assertFileKind(tx, data.receiptFileId, 'receipt')
  const [row] = await tx
    .insert(cashTransactions)
    .values({ ...data, source: 'manual', createdBy: actor.userId })
    .returning({ id: cashTransactions.id })
  if (!row) throw new Error('createCashTransaction: insert returned no row')
  return getCashTransaction(tx, row.id)
}

async function lockTransaction(tx: Tx, id: string) {
  const [row] = await tx
    .select()
    .from(cashTransactions)
    .where(eq(cashTransactions.id, id))
    .for('update')
  if (!row) throw new DomainError('not_found', 'Transaksi tidak ditemukan')
  if (row.source === 'invoice_payment') {
    throw new DomainError(
      'invalid_state',
      'Transaksi ini dari pembayaran invoice. Ubah atau hapus lewat invoicenya.',
    )
  }
  return row
}

/**
 * A PO payment edited in Kas stays a payment of that PO: money out, on the PO's
 * project and vendor, and never more than what is left to pay on the PO.
 * Deleting it stays allowed: the PO works out what was paid from Kas.
 */
async function assertPurchasePaymentEdit(
  tx: Tx,
  current: typeof cashTransactions.$inferSelect,
  data: CashTransactionData,
) {
  const purchaseOrderId = current.purchaseOrderId as string
  const [po] = await tx
    .select({
      number: purchaseOrders.number,
      total: purchaseOrders.total,
      projectId: purchaseOrders.projectId,
      vendorId: purchaseOrders.vendorId,
    })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, purchaseOrderId))
    .for('update')
  if (!po) return
  if (data.direction !== 'out') {
    throw new DomainError(
      'invalid_input',
      `Transaksi ini pembayaran ${po.number}, jadi tetap uang keluar. Hapus saja kalau salah catat.`,
    )
  }
  if ((data.projectId ?? null) !== po.projectId || (data.vendorId ?? null) !== po.vendorId) {
    throw new DomainError(
      'invalid_input',
      `Proyek dan vendor pembayaran ${po.number} mengikuti PO-nya dan tidak bisa diganti`,
    )
  }
  const [others] = await tx
    .select({ paid: sql<string>`coalesce(sum(${cashTransactions.amount}), 0)::text` })
    .from(cashTransactions)
    .where(
      and(
        eq(cashTransactions.purchaseOrderId, purchaseOrderId),
        eq(cashTransactions.direction, 'out'),
        ne(cashTransactions.id, current.id),
      ),
    )
  const left = Decimal.max(new Decimal(po.total).minus(others?.paid ?? '0'), 0)
  if (new Decimal(data.amount).gt(left)) {
    throw new DomainError(
      'invalid_input',
      `Melebihi sisa tagihan ${po.number} (Rp ${left.toNumber().toLocaleString('id-ID')})`,
    )
  }
}

export async function updateCashTransaction(tx: Tx, id: string, data: CashTransactionData) {
  const current = await lockTransaction(tx, id)
  if (current.transferId) {
    throw new DomainError('invalid_state', 'Transfer tidak bisa diubah. Hapus lalu catat ulang.')
  }
  if (current.purchaseOrderId) await assertPurchasePaymentEdit(tx, current, data)
  await usableAccount(tx, data.accountId, current.accountId)
  await usableCategory(tx, data.categoryId, data.direction, current.categoryId)
  await assertProject(tx, data.projectId)
  await usableVendor(tx, data.vendorId, current.vendorId)
  await assertFileKind(tx, data.receiptFileId, 'receipt')
  await tx.update(cashTransactions).set(data).where(eq(cashTransactions.id, id))
  return getCashTransaction(tx, id)
}

/** Deletes a transaction; a transfer goes with its other half. */
export async function deleteCashTransaction(tx: Tx, id: string) {
  const current = await lockTransaction(tx, id)
  await tx
    .delete(cashTransactions)
    .where(
      current.transferId
        ? eq(cashTransactions.transferId, current.transferId)
        : eq(cashTransactions.id, id),
    )
}

/** What a transaction looks like to the permission checks. */
export async function cashTransactionOwner(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      createdBy: cashTransactions.createdBy,
      createdAt: cashTransactions.createdAt,
      projectId: cashTransactions.projectId,
      direction: cashTransactions.direction,
      source: cashTransactions.source,
    })
    .from(cashTransactions)
    .where(eq(cashTransactions.id, id))
  if (!row) throw new DomainError('not_found', 'Transaksi tidak ditemukan')
  return row
}

/** How long field staff may still fix a project cost they recorded. */
export const ownCostEditWindowMs = 24 * 60 * 60 * 1000

/** Whether `userId` recorded this project cost themselves, recently enough to change it. */
export function isOwnRecentProjectCost(
  t: Awaited<ReturnType<typeof cashTransactionOwner>>,
  userId: string,
  now = new Date(),
) {
  return (
    t.createdBy === userId &&
    t.source === 'manual' &&
    t.direction === 'out' &&
    t.projectId !== null &&
    now.getTime() - t.createdAt.getTime() < ownCostEditWindowMs
  )
}

// ── Transfers ──

export async function createCashTransfer(tx: Tx, data: CashTransferData, actor: Actor) {
  const from = await usableAccount(tx, data.fromAccountId)
  const to = await usableAccount(tx, data.toAccountId)
  const transferId = randomUUID()
  const description = data.description ?? `Transfer ${from.name} ke ${to.name}`
  const common = {
    date: data.date,
    amount: data.amount,
    description,
    source: 'transfer' as const,
    transferId,
    createdBy: actor.userId,
  }
  await tx.insert(cashTransactions).values([
    { ...common, accountId: from.id, direction: 'out' },
    { ...common, accountId: to.id, direction: 'in' },
  ])
  return { transferId }
}

// ── Import ──

/** Adds rows from an Excel sheet as one import, which can be undone as a whole. */
export async function importCashTransactions(tx: Tx, data: CashImportData, actor: Actor) {
  await usableAccount(tx, data.accountId)
  await ensureCashSetup(tx)
  const categories = await tx.select().from(cashCategories)
  const key = (direction: CashDirection, name: string) => `${direction}:${name.toLowerCase()}`
  const byName = new Map(categories.map((c) => [key(c.direction, c.name), c.id]))

  async function fallback(direction: CashDirection) {
    const existing = byName.get(key(direction, otherCategoryName))
    if (existing) return existing
    const { id } = await createCashCategory(tx, {
      direction,
      name: otherCategoryName,
      archived: false,
    })
    byName.set(key(direction, otherCategoryName), id)
    return id
  }

  const values: (typeof cashTransactions.$inferInsert)[] = []
  // Rows of one day keep the sheet's order: the book sorts by date, then entry time.
  const start = Date.now()
  for (const [index, row] of data.rows.entries()) {
    const guess = guessCategoryName(row.description, row.direction)
    const categoryId =
      (row.category && byName.get(key(row.direction, row.category))) ||
      (guess && byName.get(key(row.direction, guess))) ||
      (await fallback(row.direction))
    values.push({
      accountId: data.accountId,
      date: row.date,
      direction: row.direction,
      amount: row.amount,
      description: row.description,
      categoryId,
      source: 'import',
      createdBy: actor.userId,
      createdAt: new Date(start + index),
    })
  }

  const [batch] = await tx
    .insert(cashImports)
    .values({
      accountId: data.accountId,
      fileName: data.fileName,
      rowCount: values.length,
      createdBy: actor.userId,
    })
    .returning({ id: cashImports.id })
  if (!batch) throw new Error('importCashTransactions: insert returned no row')
  for (let i = 0; i < values.length; i += 500) {
    await tx
      .insert(cashTransactions)
      .values(values.slice(i, i + 500).map((v) => ({ ...v, importId: batch.id })))
  }
  if (data.openingBalance != null) {
    await tx
      .update(cashAccounts)
      .set({ openingBalance: data.openingBalance })
      .where(eq(cashAccounts.id, data.accountId))
  }
  return { id: batch.id, rowCount: values.length }
}

export async function listCashImports(tx: Tx) {
  return tx
    .select({
      id: cashImports.id,
      fileName: cashImports.fileName,
      rowCount: cashImports.rowCount,
      accountName: cashAccounts.name,
      createdByName: user.name,
      createdAt: cashImports.createdAt,
    })
    .from(cashImports)
    .innerJoin(cashAccounts, eq(cashAccounts.id, cashImports.accountId))
    .leftJoin(user, eq(user.id, cashImports.createdBy))
    .orderBy(desc(cashImports.createdAt))
    .limit(20)
}

/** Removes an import and every transaction it added. */
export async function undoCashImport(tx: Tx, id: string) {
  const [row] = await tx
    .delete(cashImports)
    .where(eq(cashImports.id, id))
    .returning({ rowCount: cashImports.rowCount })
  if (!row) throw new DomainError('not_found', 'Impor tidak ditemukan')
  return row
}

// ── Project costs ──

/** Money spent on a project by cost type, and money received for it. */
export async function projectCashSummary(tx: Tx, projectId: string) {
  const rows = await tx
    .select({
      direction: cashTransactions.direction,
      costType: cashTransactions.costType,
      total: money(sql`sum(${cashTransactions.amount})`),
      count: count(),
    })
    .from(cashTransactions)
    .where(eq(cashTransactions.projectId, projectId))
    .groupBy(cashTransactions.direction, cashTransactions.costType)
  const costs: Record<ProjectCostType, string> = {
    material: '0.00',
    labor: '0.00',
    subcontract: '0.00',
    other: '0.00',
  }
  let totalCost = new Decimal(0)
  let totalIn = new Decimal(0)
  let transactions = 0
  for (const r of rows) {
    transactions += r.count
    if (r.direction === 'in') totalIn = totalIn.plus(r.total)
    else {
      totalCost = totalCost.plus(r.total)
      const type = r.costType ?? 'other'
      costs[type] = new Decimal(costs[type]).plus(r.total).toFixed(2)
    }
  }
  // Material taken from the warehouse counts as material cost at its average price.
  const fromStock = await projectStockCost(tx, projectId)
  costs.material = new Decimal(costs.material).plus(fromStock).toFixed(2)
  totalCost = totalCost.plus(fromStock)
  return {
    costs,
    totalCost: totalCost.toFixed(2),
    totalIn: totalIn.toFixed(2),
    fromStock,
    transactions,
  }
}

/** Active projects to allocate a cost to, newest first. */
export async function cashProjectOptions(tx: Tx) {
  return tx
    .select({ id: projects.id, number: projects.number, name: projects.name })
    .from(projects)
    .where(
      inArray(projects.status, [
        'preparation',
        'fabrication',
        'delivery',
        'completed',
        'retention',
      ]),
    )
    .orderBy(desc(projects.createdAt))
}
