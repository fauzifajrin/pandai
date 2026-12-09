import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm'
import { listCashAccounts } from './cash'
import { projectBudgets } from './estimates'
import { receivableSummary } from './invoices'
import { dueLeadFollowUps } from './leads'
import { todayIn } from './numbering'

const { cashTransactions, customers, projects, stockMovements } = schema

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
  },
) {
  const today = todayIn()
  // Sequential: one transaction runs one query at a time.
  const cash = allowed.cash ? await cashSummary(tx, today) : null
  const receivables = allowed.receivables ? await receivableSummary(tx) : null
  const projectStats = allowed.projects ? await projectCounts(tx, today) : null
  const profit = allowed.profit ? await projectProfits(tx, { withPlan: allowed.plan }) : null
  const leadFollowUps = allowed.leads ? await dueLeadFollowUps(tx, today) : null
  return { today, cash, receivables, projects: projectStats, profit, leadFollowUps }
}
