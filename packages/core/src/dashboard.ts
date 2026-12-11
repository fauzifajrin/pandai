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
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  sql,
} from 'drizzle-orm'
import { listCashAccounts } from './cash'
import { projectBudgets } from './estimates'
import { latestProgress } from './field-updates'
import { invoiceAging, receivableSummary } from './invoices'
import { dueLeadFollowUps } from './leads'
import { quoteNumber, todayIn } from './numbering'
import { listStock } from './stock'

const { cashCategories, cashTransactions, customers, projects, quotes, stockMovements } = schema

const activeStatuses = ['preparation', 'fabrication', 'delivery'] as const

/** Money on hand across open accounts, and what moved today (transfers left out). */
export async function cashSummary(tx: Tx, today = todayIn()) {
  const accounts = (await listCashAccounts(tx)).filter((a) => !a.archived)
  const moved = await tx
    .select({
      direction: cashTransactions.direction,
      total: sql<string>`coalesce(sum(${cashTransactions.amount}), 0)::numeric(15,2)::text`,
      count: count(),
    })
    .from(cashTransactions)
    .where(and(eq(cashTransactions.date, today), isNull(cashTransactions.transferId)))
    .groupBy(cashTransactions.direction)
  const of = (direction: 'in' | 'out') => moved.find((m) => m.direction === direction)
  return {
    balance: accounts.reduce((sum, a) => sum.plus(a.balance ?? 0), new Decimal(0)).toFixed(2),
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, balance: a.balance ?? '0.00' })),
    todayIn: of('in')?.total ?? '0.00',
    todayOut: of('out')?.total ?? '0.00',
    transactionsToday: (of('in')?.count ?? 0) + (of('out')?.count ?? 0),
  }
}

/** Running projects by stage, and how many are past their target date. */
export async function projectCounts(tx: Tx, today = todayIn()) {
  const rows = await tx
    .select({ status: projects.status, count: count() })
    .from(projects)
    .where(inArray(projects.status, [...activeStatuses, 'retention']))
    .groupBy(projects.status)
  const [late] = await tx
    .select({ count: count() })
    .from(projects)
    .where(
      and(
        inArray(projects.status, [...activeStatuses]),
        isNotNull(projects.targetDate),
        lt(projects.targetDate, today),
      ),
    )
  const of = (status: string) => rows.find((r) => r.status === status)?.count ?? 0
  return {
    active: activeStatuses.reduce((sum, s) => sum + of(s), 0),
    byStatus: {
      preparation: of('preparation'),
      fabrication: of('fabrication'),
      delivery: of('delivery'),
      retention: of('retention'),
    },
    late: late?.count ?? 0,
  }
}

/**
 * Profit per project: contract value against planned HPP (from the estimate
 * behind its quote) and the costs booked to it. Cancelled projects are left out.
 */
export async function projectProfits(tx: Tx, { withPlan }: { withPlan: boolean }) {
  const spent = tx
    .select({
      projectId: cashTransactions.projectId,
      actual: sql<string>`sum(${cashTransactions.amount})`.as('actual'),
    })
    .from(cashTransactions)
    .where(and(isNotNull(cashTransactions.projectId), eq(cashTransactions.direction, 'out')))
    .groupBy(cashTransactions.projectId)
    .as('spent')
  // Material taken from the warehouse, at the cost it was charged at.
  const taken = tx
    .select({
      projectId: stockMovements.projectId,
      value: sql<string>`-sum(${stockMovements.qty} * coalesce(${stockMovements.unitCost}, 0))`.as(
        'taken_value',
      ),
    })
    .from(stockMovements)
    .where(inArray(stockMovements.kind, ['use', 'return']))
    .groupBy(stockMovements.projectId)
    .as('taken')
  const rows = await tx
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      status: projects.status,
      customerName: customers.name,
      contractValue: projects.contractValue,
      actual: sql<string>`(coalesce(${spent.actual}, 0) + coalesce(${taken.value}, 0))::numeric(15,2)::text`,
    })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .leftJoin(spent, eq(spent.projectId, projects.id))
    .leftJoin(taken, eq(taken.projectId, projects.id))
    .where(ne(projects.status, 'cancelled'))
    .orderBy(desc(projects.createdAt))
  const plans = withPlan
    ? await projectBudgets(
        tx,
        rows.map((r) => r.id),
      )
    : new Map()
  return rows.map((r) => {
    const contract = new Decimal(r.contractValue)
    const margin = contract.minus(r.actual)
    const plan = plans.get(r.id)
    const plannedMargin = plan ? contract.minus(plan.hpp) : null
    const percentOf = (value: Decimal) =>
      contract.gt(0) ? value.dividedBy(contract).times(100).toDecimalPlaces(1).toFixed(1) : null
    return {
      ...r,
      hpp: plan?.hpp ?? null,
      estimate: plan?.estimate ?? null,
      plannedMargin: plannedMargin?.toFixed(2) ?? null,
      plannedMarginPercent: plannedMargin ? percentOf(plannedMargin) : null,
      margin: margin.toFixed(2),
      marginPercent: percentOf(margin),
    }
  })
}

/** Open invoices by age, and the few most in need of chasing: overdue first, then due soonest. */
export async function receivableAging(tx: Tx, limit = 5) {
  const aging = await invoiceAging(tx)
  const urgent = aging.customers
    .flatMap((c) => c.invoices)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      number: r.number,
      customerName: r.customerName,
      subject: r.subject,
      dueDate: r.dueDate,
      balance: r.balance,
      daysOverdue: r.daysOverdue,
    }))
  return { buckets: aging.buckets, total: aging.total, urgent }
}

/**
 * Sent quotes still waiting for an answer, newest first, and how many sent
 * quotes passed their validity date without one.
 */
export async function awaitingQuotes(tx: Tx, today = todayIn(), limit = 5) {
  const valid = and(eq(quotes.status, 'sent'), gte(quotes.validUntil, today))
  const rows = await tx
    .select({
      id: quotes.id,
      baseNumber: quotes.baseNumber,
      revision: quotes.revision,
      subject: quotes.subject,
      customerName: sql<string>`${quotes.customerSnapshot}->>'name'`,
      issueDate: quotes.issueDate,
      validUntil: quotes.validUntil,
      total: quotes.total,
    })
    .from(quotes)
    .where(valid)
    .orderBy(desc(quotes.issueDate), desc(quotes.createdAt))
    .limit(limit)
  const [counts] = await tx
    .select({
      waiting: sql<number>`count(*) filter (where ${quotes.validUntil} >= ${today})::int`,
      expired: sql<number>`count(*) filter (where ${quotes.validUntil} < ${today})::int`,
    })
    .from(quotes)
    .where(eq(quotes.status, 'sent'))
  return {
    waiting: counts?.waiting ?? 0,
    expired: counts?.expired ?? 0,
    rows: rows.map(({ baseNumber, revision, ...r }) => ({
      ...r,
      number: quoteNumber(baseNumber, revision),
    })),
  }
}

/** Running jobs with their last reported progress, nearest target date first. */
export async function runningProjects(tx: Tx, limit = 6) {
  const rows = await tx
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      status: projects.status,
      customerName: customers.name,
      targetDate: projects.targetDate,
    })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(inArray(projects.status, [...activeStatuses]))
    .orderBy(sql`${projects.targetDate} asc nulls last`, asc(projects.createdAt))
    .limit(limit)
  const progress = await latestProgress(
    tx,
    rows.map((r) => r.id),
  )
  return rows.map((r) => ({ ...r, progress: progress.get(r.id)?.percent ?? null }))
}

/** Active stock items at or under their minimum. */
export async function lowStock(tx: Tx, limit = 5) {
  const { rows } = await listStock(tx, { showValue: false })
  const low = rows.filter((r) => r.low)
  return {
    count: low.length,
    rows: low.slice(0, limit).map((r) => ({
      id: r.id,
      name: r.name,
      unit: r.unit,
      balance: r.balance,
      minQty: r.minQty,
    })),
  }
}

/** The dashboard's numbers, each part only for who may see it. */
export async function dashboardData(
  tx: Tx,
  allowed: {
    cash: boolean
    receivables: boolean
    projects: boolean
    profit: boolean
    plan: boolean
    leads?: boolean
    quotes?: boolean
    stock?: boolean
  },
) {
  const today = todayIn()
  // Sequential: one transaction runs one query at a time.
  const cash = allowed.cash ? await cashSummary(tx, today) : null
  const receivables = allowed.receivables ? await receivableSummary(tx) : null
  const aging = allowed.receivables ? await receivableAging(tx) : null
  const projectStats = allowed.projects ? await projectCounts(tx, today) : null
  const running = allowed.projects ? await runningProjects(tx) : null
  const profit = allowed.profit ? await projectProfits(tx, { withPlan: allowed.plan }) : null
  const leadFollowUps = allowed.leads ? await dueLeadFollowUps(tx, today) : null
  const quoteQueue = allowed.quotes ? await awaitingQuotes(tx, today) : null
  const stock = allowed.stock ? await lowStock(tx) : null
  return {
    today,
    cash,
    receivables,
    aging,
    projects: projectStats,
    running,
    profit,
    leadFollowUps,
    quotes: quoteQueue,
    lowStock: stock,
  }
}

/** The calendar months ending with today's, oldest first: ['2026-07', …, '2026-12']. */
export function monthRange(today: string, months: number) {
  const [y = 0, m = 1] = today.split('-').map(Number)
  return Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - months + i, 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  })
}

const monthOf = (column: typeof cashTransactions.date) => sql<string>`to_char(${column}, 'YYYY-MM')`

/**
 * Money in and out per month (transfers between own accounts left out), and
 * where the money went, by category, over the same months.
 */
export async function cashTrend(tx: Tx, months: string[], today: string, topCategories = 5) {
  const from = `${months[0]}-01`
  const inRange = and(
    gte(cashTransactions.date, from),
    lte(cashTransactions.date, today),
    isNull(cashTransactions.transferId),
  )
  const month = monthOf(cashTransactions.date)
  const rows = await tx
    .select({
      month,
      direction: cashTransactions.direction,
      total: sql<string>`sum(${cashTransactions.amount})::numeric(15,2)::text`,
    })
    .from(cashTransactions)
    .where(inRange)
    .groupBy(month, cashTransactions.direction)
  const of = (m: string, direction: 'in' | 'out') =>
    rows.find((r) => r.month === m && r.direction === direction)?.total ?? '0.00'
  const series = months.map((m) => ({ month: m, in: of(m, 'in'), out: of(m, 'out') }))
  const sum = (values: string[]) =>
    values.reduce((total, v) => total.plus(v), new Decimal(0)).toFixed(2)
  const totalIn = sum(series.map((s) => s.in))
  const totalOut = sum(series.map((s) => s.out))

  const spent = await tx
    .select({
      name: cashCategories.name,
      total: sql<string>`sum(${cashTransactions.amount})::numeric(15,2)::text`,
    })
    .from(cashTransactions)
    .innerJoin(cashCategories, eq(cashCategories.id, cashTransactions.categoryId))
    .where(and(inRange, eq(cashTransactions.direction, 'out')))
    .groupBy(cashCategories.name)
    .orderBy(sql`sum(${cashTransactions.amount}) desc`)
  const rest = spent.slice(topCategories)
  return {
    months: series,
    totalIn,
    totalOut,
    net: new Decimal(totalIn).minus(totalOut).toFixed(2),
    categories: [
      ...spent.slice(0, topCategories).map((c) => ({ name: c.name, amount: c.total })),
      ...(rest.length > 0
        ? [{ name: `${rest.length} kategori lain`, amount: sum(rest.map((c) => c.total)) }]
        : []),
    ],
  }
}

/**
 * Quotes issued in the months, by outcome. A sent quote past its validity date
 * with no answer counts as expired; revisions replaced by a newer one and
 * cancelled quotes are left out. The win rate is accepted against every quote
 * with an outcome (accepted, rejected or expired).
 */
export async function quoteTrend(tx: Tx, months: string[], today: string) {
  const outcome = sql<string>`case
    when ${quotes.status} = 'sent' and ${quotes.validUntil} < ${today} then 'expired'
    when ${quotes.status} = 'sent' then 'waiting'
    else ${quotes.status}::text end`
  const rows = await tx
    .select({
      outcome,
      count: count(),
      total: sql<string>`coalesce(sum(${quotes.total}), 0)::numeric(15,2)::text`,
    })
    .from(quotes)
    .where(
      and(
        gte(quotes.issueDate, `${months[0]}-01`),
        lte(quotes.issueDate, today),
        inArray(quotes.status, ['draft', 'sent', 'accepted', 'rejected']),
      ),
    )
    // By position: the expression carries a parameter, so repeating it would not match.
    .groupBy(sql`1`)
  const of = (key: string) => {
    const r = rows.find((row) => row.outcome === key)
    return { count: r?.count ?? 0, amount: r?.total ?? '0.00' }
  }
  const byOutcome = {
    accepted: of('accepted'),
    waiting: of('waiting'),
    expired: of('expired'),
    rejected: of('rejected'),
  }
  const sent = Object.values(byOutcome)
  const decided = byOutcome.accepted.count + byOutcome.rejected.count + byOutcome.expired.count
  return {
    count: sent.reduce((n, o) => n + o.count, 0),
    amount: sent.reduce((total, o) => total.plus(o.amount), new Decimal(0)).toFixed(2),
    byOutcome,
    drafts: of('draft').count,
    decided,
    winRate:
      decided > 0
        ? new Decimal(byOutcome.accepted.count).dividedBy(decided).times(100).toFixed(1)
        : null,
  }
}

/** The dashboard's trends over the last `months` calendar months. */
export async function dashboardTrend(
  tx: Tx,
  months: number,
  allowed: { cash: boolean; quotes: boolean },
) {
  const today = todayIn()
  const range = monthRange(today, months)
  const cash = allowed.cash ? await cashTrend(tx, range, today) : null
  const quoteStats = allowed.quotes ? await quoteTrend(tx, range, today) : null
  return { today, from: `${range[0]}-01`, cash, quotes: quoteStats }
}
