// The reports page: one period to date against the same stretch of the period
// before, per area (sales, money, projects), with the gaps a business can still
// close and what it closed in the period.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, count, eq, gte, inArray, isNull, lt, lte, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import { inOpenAccount, movesOpenMoney } from './cash'
import { lowStock, monthRange, projectCounts, projectProfits, receivableAging } from './dashboard'
import { receivableSummary } from './invoices'
import { openLeadStages } from './leads'
import { addDays, todayIn } from './numbering'
import { listPurchases } from './purchases'

const {
  cashCategories,
  cashTransactions,
  invoicePayments,
  invoices,
  leads,
  projectActivities,
  projects,
  projectTerms,
  quotes,
} = schema

export const reportPeriods = ['month', 'quarter', 'year'] as const
export type ReportPeriod = (typeof reportPeriods)[number]
export const reportQuery = z.object({ period: z.enum(reportPeriods).default('month') })

const periodMonths: Record<ReportPeriod, number> = { month: 1, quarter: 3, year: 12 }

/** The same day `months` earlier, kept inside that month: 31 Mar less one month is 28/29 Feb. */
export function shiftMonths(date: string, months: number) {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 - months, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(d, last))
  return first.toISOString().slice(0, 10)
}

/**
 * The period to date (this month, quarter or year up to today) and the same
 * stretch of the one before, so a half-finished month is never measured
 * against a whole one.
 */
export function reportRange(today: string, period: ReportPeriod) {
  const [y = 0, m = 1] = today.split('-').map(Number)
  const startMonth =
    period === 'month' ? m : period === 'quarter' ? Math.floor((m - 1) / 3) * 3 + 1 : 1
  const from = `${y}-${String(startMonth).padStart(2, '0')}-01`
  const n = periodMonths[period]
  return {
    period,
    from,
    to: today,
    prevFrom: shiftMonths(from, n),
    prevTo: shiftMonths(today, n),
    /** Months for the small trend lines: 6 for a month or quarter, 12 for a year. */
    months: monthRange(today, period === 'year' ? 12 : 6),
  }
}

type Range = { from: string; to: string }
const sum = (values: Decimal.Value[]) =>
  values.reduce<Decimal>((total, v) => total.plus(v), new Decimal(0)).toFixed(2)
const ratio = (part: Decimal.Value, whole: Decimal.Value) =>
  new Decimal(whole).gt(0) ? new Decimal(part).dividedBy(whole).times(100).toNumber() : null
const wib = (column: unknown) => sql`(${column} at time zone 'Asia/Jakarta')::date`
const monthOf = (column: unknown) => sql<string>`to_char(${column}, 'YYYY-MM')`

// ── Sales ──

/** Outcome of a quote as of today: an unanswered one past its validity date has expired. */
const outcomeOf = (today: string) => sql<string>`case
  when ${quotes.status} = 'sent' and ${quotes.validUntil} < ${today} then 'expired'
  when ${quotes.status} = 'sent' then 'waiting'
  else ${quotes.status}::text end`

/** Quotes issued in the range by outcome; the win rate counts quotes that have one. */
async function quoteOutcomes(tx: Tx, range: Range, today: string) {
  const rows = await tx
    .select({
      outcome: outcomeOf(today),
      count: count(),
      total: sql<string>`coalesce(sum(${quotes.total}), 0)::numeric(15,2)::text`,
    })
    .from(quotes)
    .where(
      and(
        gte(quotes.issueDate, range.from),
        lte(quotes.issueDate, range.to),
        inArray(quotes.status, ['sent', 'accepted', 'rejected']),
      ),
    )
    .groupBy(sql`1`)
  const of = (key: string) => {
    const r = rows.find((row) => row.outcome === key)
    return { count: r?.count ?? 0, amount: r?.total ?? '0.00' }
  }
  const accepted = of('accepted')
  const rejected = of('rejected')
  const expired = of('expired')
  const waiting = of('waiting')
  const decided = accepted.count + rejected.count + expired.count
  const [speed] = await tx
    .select({
      days: sql<
        string | null
      >`avg(${wib(quotes.decidedAt)} - ${quotes.issueDate})::numeric(6,1)::text`,
    })
    .from(quotes)
    .where(
      and(
        eq(quotes.status, 'accepted'),
        gte(quotes.issueDate, range.from),
        lte(quotes.issueDate, range.to),
      ),
    )
  return {
    sent: accepted.count + rejected.count + expired.count + waiting.count,
    amount: sum([accepted.amount, rejected.amount, expired.amount, waiting.amount]),
    byOutcome: { accepted, waiting, expired, rejected },
    winRate: decided > 0 ? (accepted.count / decided) * 100 : null,
    averageWon:
      accepted.count > 0 ? new Decimal(accepted.amount).dividedBy(accepted.count).toFixed(2) : null,
    daysToYes: speed?.days == null ? null : Number(speed.days),
  }
}

async function salesTrend(tx: Tx, months: string[], today: string) {
  const month = monthOf(quotes.issueDate)
  const rows = await tx
    .select({
      month,
      won: sql<string>`coalesce(sum(${quotes.total}) filter (where ${quotes.status} = 'accepted'), 0)::numeric(15,2)::text`,
      accepted: sql<number>`count(*) filter (where ${quotes.status} = 'accepted')::int`,
      decided: sql<number>`count(*) filter (where ${quotes.status} in ('accepted', 'rejected') or (${quotes.status} = 'sent' and ${quotes.validUntil} < ${today}))::int`,
    })
    .from(quotes)
    .where(
      and(
        gte(quotes.issueDate, `${months[0]}-01`),
        lte(quotes.issueDate, today),
        inArray(quotes.status, ['sent', 'accepted', 'rejected']),
      ),
    )
    .groupBy(sql`1`)
  return months.map((m) => {
    const r = rows.find((row) => row.month === m)
    return {
      month: m,
      won: Number(r?.won ?? 0),
      winRate: r && r.decided > 0 ? (r.accepted / r.decided) * 100 : null,
    }
  })
}

async function salesReport(
  tx: Tx,
  range: ReturnType<typeof reportRange>,
  today: string,
  allowed: { leads: boolean },
) {
  const current = await quoteOutcomes(tx, range, today)
  const previous = await quoteOutcomes(tx, { from: range.prevFrom, to: range.prevTo }, today)
  const trend = await salesTrend(tx, range.months, today)

  const customer = sql<string>`${quotes.customerSnapshot}->>'name'`
  const topCustomers = await tx
    .select({
      name: customer,
      amount: sql<string>`sum(${quotes.total})::numeric(15,2)::text`,
      count: count(),
    })
    .from(quotes)
    .where(
      and(
        eq(quotes.status, 'accepted'),
        gte(quotes.issueDate, range.from),
        lte(quotes.issueDate, range.to),
      ),
    )
    .groupBy(sql`1`)
    .orderBy(sql`sum(${quotes.total}) desc`)
    .limit(5)

  const open = async (where: ReturnType<typeof and>) => {
    const [r] = await tx
      .select({
        count: count(),
        amount: sql<string>`coalesce(sum(${quotes.total}), 0)::numeric(15,2)::text`,
      })
      .from(quotes)
      .where(where)
    return { count: r?.count ?? 0, amount: r?.amount ?? '0.00' }
  }
  const waiting = await open(and(eq(quotes.status, 'sent'), gte(quotes.validUntil, today)))
  const expired = await open(
    and(
      eq(quotes.status, 'sent'),
      lt(quotes.validUntil, today),
      gte(quotes.validUntil, addDays(today, -90)),
    ),
  )
  const drafts = await open(eq(quotes.status, 'draft'))
  const [dueLeads] = allowed.leads
    ? await tx
        .select({ count: count() })
        .from(leads)
        .where(
          and(inArray(leads.stage, openLeadStages), sql`${leads.followUpOn} <= ${today}::date`),
        )
    : []

  // Decided in the period, whenever the quote went out.
  const decidedIn = and(
    sql`${wib(quotes.decidedAt)} >= ${range.from}::date`,
    sql`${wib(quotes.decidedAt)} <= ${range.to}::date`,
  )
  const [closed] = await tx
    .select({
      won: sql<number>`count(*) filter (where ${quotes.status} = 'accepted')::int`,
      wonAmount: sql<string>`coalesce(sum(${quotes.total}) filter (where ${quotes.status} = 'accepted'), 0)::numeric(15,2)::text`,
      lost: sql<number>`count(*) filter (where ${quotes.status} = 'rejected')::int`,
    })
    .from(quotes)
    .where(and(inArray(quotes.status, ['accepted', 'rejected']), decidedIn))

  const winRate = current.winRate ?? previous.winRate
  const likely = (amount: string) =>
    winRate == null ? null : new Decimal(amount).times(winRate).dividedBy(100).toFixed(2)
  return {
    current,
    previous,
    trend,
    topCustomers,
    gaps: {
      waiting: { ...waiting, likely: likely(waiting.amount) },
      expired: { ...expired, likely: likely(expired.amount) },
      drafts: { ...drafts, likely: likely(drafts.amount) },
      leads: allowed.leads ? { count: dueLeads?.count ?? 0 } : null,
    },
    closed: {
      won: closed?.won ?? 0,
      wonAmount: closed?.wonAmount ?? '0.00',
      lost: closed?.lost ?? 0,
    },
  }
}

// ── Money ──

const cashIn = (range: Range) =>
  and(
    gte(cashTransactions.date, range.from),
    lte(cashTransactions.date, range.to),
    inOpenAccount,
    movesOpenMoney,
  )

async function cashTotals(tx: Tx, range: Range) {
  const rows = await tx
    .select({
      direction: cashTransactions.direction,
      total: sql<string>`sum(${cashTransactions.amount})::numeric(15,2)::text`,
    })
    .from(cashTransactions)
    .where(cashIn(range))
    .groupBy(cashTransactions.direction)
  const of = (d: 'in' | 'out') => rows.find((r) => r.direction === d)?.total ?? '0.00'
  return { in: of('in'), out: of('out'), kept: new Decimal(of('in')).minus(of('out')).toFixed(2) }
}

/** Money in, then each kind of spending taken off it, down to what was kept. */
async function cashWaterfall(tx: Tx, range: Range, top = 5) {
  const spent = await tx
    .select({
      name: sql<string>`coalesce(${cashCategories.name}, 'Tanpa kategori')`,
      total: sql<string>`sum(${cashTransactions.amount})::numeric(15,2)::text`,
    })
    .from(cashTransactions)
    .leftJoin(cashCategories, eq(cashCategories.id, cashTransactions.categoryId))
    .where(and(cashIn(range), eq(cashTransactions.direction, 'out')))
    .groupBy(sql`1`)
    .orderBy(sql`sum(${cashTransactions.amount}) desc`)
  const rest = spent.slice(top)
  return [
    ...spent.slice(0, top).map((c) => ({ name: c.name, amount: c.total })),
    ...(rest.length > 0 ? [{ name: 'Lainnya', amount: sum(rest.map((c) => c.total)) }] : []),
  ]
}

async function cashTrendLine(tx: Tx, months: string[], today: string) {
  const month = monthOf(cashTransactions.date)
  const rows = await tx
    .select({
      month,
      in: sql<string>`coalesce(sum(${cashTransactions.amount}) filter (where ${cashTransactions.direction} = 'in'), 0)::text`,
      out: sql<string>`coalesce(sum(${cashTransactions.amount}) filter (where ${cashTransactions.direction} = 'out'), 0)::text`,
    })
    .from(cashTransactions)
    .where(cashIn({ from: `${months[0]}-01`, to: today }))
    .groupBy(sql`1`)
  return months.map((m) => {
    const r = rows.find((row) => row.month === m)
    return { month: m, in: Number(r?.in ?? 0), out: Number(r?.out ?? 0) }
  })
}

const billed = and(ne(invoices.status, 'draft'), ne(invoices.status, 'cancelled'))

/**
 * Of what fell due in the range, the share paid by its due date (withheld tax
 * counts as paid), and what was billed and how fast it was paid.
 */
async function receivableStats(tx: Tx, range: Range) {
  const paidByDue = tx
    .select({
      invoiceId: invoicePayments.invoiceId,
      paid: sql<string>`sum(${invoicePayments.amount} + ${invoicePayments.withholdingAmount})`.as(
        'paid_by_due',
      ),
    })
    .from(invoicePayments)
    .innerJoin(invoices, eq(invoices.id, invoicePayments.invoiceId))
    .where(lte(invoicePayments.date, invoices.dueDate))
    .groupBy(invoicePayments.invoiceId)
    .as('paid_by_due')
  const [due] = await tx
    .select({
      due: sql<string>`coalesce(sum(${invoices.amountDue}), 0)::numeric(15,2)::text`,
      onTime: sql<string>`coalesce(sum(least(coalesce(${paidByDue.paid}, 0), ${invoices.amountDue})), 0)::numeric(15,2)::text`,
      count: count(),
    })
    .from(invoices)
    .leftJoin(paidByDue, eq(paidByDue.invoiceId, invoices.id))
    .where(and(billed, gte(invoices.dueDate, range.from), lte(invoices.dueDate, range.to)))
  const [issued] = await tx
    .select({ amount: sql<string>`coalesce(sum(${invoices.total}), 0)::numeric(15,2)::text` })
    .from(invoices)
    // A retention invoice bills part of a termin again.
    .where(
      and(
        billed,
        ne(invoices.kind, 'retention'),
        gte(invoices.issueDate, range.from),
        lte(invoices.issueDate, range.to),
      ),
    )
  const [paid] = await tx
    .select({
      count: count(),
      amount: sql<string>`coalesce(sum(${invoices.amountDue}), 0)::numeric(15,2)::text`,
      onTime: sql<number>`count(*) filter (where ${invoices.paidAt} <= ${invoices.dueDate})::int`,
      days: sql<string | null>`avg(${invoices.paidAt} - ${invoices.issueDate})::numeric(6,1)::text`,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.status, 'paid'),
        gte(invoices.paidAt, range.from),
        lte(invoices.paidAt, range.to),
      ),
    )
  return {
    due: due?.due ?? '0.00',
    dueCount: due?.count ?? 0,
    paidOnTime: due?.onTime ?? '0.00',
    onTimeRate: ratio(due?.onTime ?? 0, due?.due ?? 0),
    issued: issued?.amount ?? '0.00',
    paid: {
      count: paid?.count ?? 0,
      amount: paid?.amount ?? '0.00',
      onTime: paid?.onTime ?? 0,
      days: paid?.days == null ? null : Number(paid.days),
    },
  }
}

async function billedTrend(tx: Tx, months: string[], today: string) {
  const month = monthOf(invoices.issueDate)
  const rows = await tx
    .select({ month, amount: sql<string>`sum(${invoices.total})::text` })
    .from(invoices)
    .where(
      and(
        billed,
        ne(invoices.kind, 'retention'),
        gte(invoices.issueDate, `${months[0]}-01`),
        lte(invoices.issueDate, today),
      ),
    )
    .groupBy(sql`1`)
  return months.map((m) => ({
    month: m,
    amount: Number(rows.find((r) => r.month === m)?.amount ?? 0),
  }))
}

/** Termins of finished projects that no invoice bills yet, valued at their share of the contract. */
async function unbilledTerms(tx: Tx) {
  const [r] = await tx
    .select({
      count: count(),
      projects: sql<number>`count(distinct ${projects.id})::int`,
      amount: sql<string>`coalesce(sum(${projects.contractValue} * ${projectTerms.percent} / 100), 0)::numeric(15,2)::text`,
    })
    .from(projectTerms)
    .innerJoin(projects, eq(projects.id, projectTerms.projectId))
    .leftJoin(invoices, and(eq(invoices.termId, projectTerms.id), ne(invoices.status, 'cancelled')))
    .where(and(inArray(projects.status, ['completed', 'retention']), isNull(invoices.id)))
  return { count: r?.count ?? 0, projects: r?.projects ?? 0, amount: r?.amount ?? '0.00' }
}

async function moneyReport(
  tx: Tx,
  range: ReturnType<typeof reportRange>,
  today: string,
  allowed: { cash: boolean; receivables: boolean; purchases: boolean; projectValue: boolean },
) {
  const prev = { from: range.prevFrom, to: range.prevTo }
  const cash = allowed.cash
    ? {
        current: await cashTotals(tx, range),
        previous: await cashTotals(tx, prev),
        waterfall: await cashWaterfall(tx, range),
        trend: await cashTrendLine(tx, range.months, today),
      }
    : null
  const receivables = allowed.receivables
    ? {
        current: await receivableStats(tx, range),
        previous: await receivableStats(tx, prev),
        trend: await billedTrend(tx, range.months, today),
        aging: await receivableAging(tx, 0),
        open: await receivableSummary(tx),
        drafts: await (async () => {
          const [r] = await tx
            .select({
              count: count(),
              amount: sql<string>`coalesce(sum(${invoices.amountDue}), 0)::numeric(15,2)::text`,
            })
            .from(invoices)
            .where(eq(invoices.status, 'draft'))
          return { count: r?.count ?? 0, amount: r?.amount ?? '0.00' }
        })(),
        unbilled: allowed.projectValue ? await unbilledTerms(tx) : null,
      }
    : null
  const payable = allowed.purchases
    ? await (async () => {
        const { rows, payable } = await listPurchases(tx, { view: 'payable' })
        return { count: rows.length, amount: payable }
      })()
    : null
  return { cash, receivables, payable }
}

// ── Projects ──

/** Projects that reached "completed" in the range, and how many by their target date. */
async function completedIn(tx: Tx, range: Range) {
  const reached = tx
    .select({
      projectId: projectActivities.projectId,
      on: sql<string>`min(${wib(projectActivities.createdAt)})`.as('reached_on'),
    })
    .from(projectActivities)
    .where(eq(projectActivities.toStatus, 'completed'))
    .groupBy(projectActivities.projectId)
    .as('reached')
  const [r] = await tx
    .select({
      count: count(),
      onTime: sql<number>`count(*) filter (where ${projects.targetDate} is null or ${reached.on} <= ${projects.targetDate})::int`,
      value: sql<string>`coalesce(sum(${projects.contractValue}), 0)::numeric(15,2)::text`,
    })
    .from(reached)
    .innerJoin(projects, eq(projects.id, reached.projectId))
    .where(
      and(
        sql`${reached.on} >= ${range.from}::date`,
        sql`${reached.on} <= ${range.to}::date`,
        ne(projects.status, 'cancelled'),
      ),
    )
  return { count: r?.count ?? 0, onTime: r?.onTime ?? 0, value: r?.value ?? '0.00' }
}

const startedOn = sql`coalesce(${projects.poDate}, ${wib(projects.createdAt)})`

async function newContracts(tx: Tx, range: Range) {
  const [r] = await tx
    .select({
      count: count(),
      amount: sql<string>`coalesce(sum(${projects.contractValue}), 0)::numeric(15,2)::text`,
    })
    .from(projects)
    .where(
      and(
        ne(projects.status, 'cancelled'),
        sql`${startedOn} >= ${range.from}::date`,
        sql`${startedOn} <= ${range.to}::date`,
      ),
    )
  return { count: r?.count ?? 0, amount: r?.amount ?? '0.00' }
}

async function contractTrend(tx: Tx, months: string[], today: string) {
  const month = sql<string>`to_char(${startedOn}, 'YYYY-MM')`
  const rows = await tx
    .select({ month, amount: sql<string>`sum(${projects.contractValue})::text` })
    .from(projects)
    .where(
      and(
        ne(projects.status, 'cancelled'),
        sql`${startedOn} >= ${`${months[0]}-01`}::date`,
        sql`${startedOn} <= ${today}::date`,
      ),
    )
    .groupBy(sql`1`)
  return months.map((m) => ({
    month: m,
    amount: Number(rows.find((r) => r.month === m)?.amount ?? 0),
  }))
}

async function projectReport(
  tx: Tx,
  range: ReturnType<typeof reportRange>,
  today: string,
  allowed: { value: boolean; profit: boolean; plan: boolean; stock: boolean },
) {
  const counts = await projectCounts(tx, today)
  const late = await tx
    .select({
      count: count(),
      value: sql<string>`coalesce(sum(${projects.contractValue}), 0)::numeric(15,2)::text`,
    })
    .from(projects)
    .where(
      and(
        inArray(projects.status, ['preparation', 'fabrication', 'delivery']),
        lt(projects.targetDate, today),
      ),
    )
  const completed = await completedIn(tx, range)
  const completedBefore = await completedIn(tx, { from: range.prevFrom, to: range.prevTo })

  // Margin against plan for jobs still running or just finished.
  const margins = allowed.profit
    ? (await projectProfits(tx, { withPlan: allowed.plan }))
        .filter((p) =>
          ['preparation', 'fabrication', 'delivery', 'completed', 'retention'].includes(p.status),
        )
        .filter((p) => Number(p.contractValue) > 0 && Number(p.actual) > 0)
    : null
  const overrun = margins?.filter((p) => p.hpp != null && new Decimal(p.actual).gt(p.hpp)) ?? []
  const stock = allowed.stock ? await lowStock(tx, 0) : null

  return {
    counts,
    onTrackRate: counts.active > 0 ? ((counts.active - counts.late) / counts.active) * 100 : null,
    completed,
    completedBefore,
    contracts: allowed.value
      ? {
          current: await newContracts(tx, range),
          previous: await newContracts(tx, { from: range.prevFrom, to: range.prevTo }),
          trend: await contractTrend(tx, range.months, today),
        }
      : null,
    margins: margins
      ? margins
          .map((p) => ({
            id: p.id,
            number: p.number,
            name: p.name,
            customerName: p.customerName,
            marginPercent: p.marginPercent == null ? null : Number(p.marginPercent),
            plannedMarginPercent:
              p.plannedMarginPercent == null ? null : Number(p.plannedMarginPercent),
          }))
          // Furthest under plan first, then the thinnest margins.
          .sort(
            (a, b) =>
              (a.marginPercent ?? 0) -
                (a.plannedMarginPercent ?? a.marginPercent ?? 0) -
                ((b.marginPercent ?? 0) - (b.plannedMarginPercent ?? b.marginPercent ?? 0)) ||
              (a.marginPercent ?? 0) - (b.marginPercent ?? 0),
          )
          .slice(0, 6)
      : null,
    gaps: {
      late: {
        count: late[0]?.count ?? 0,
        value: allowed.value ? (late[0]?.value ?? '0.00') : null,
      },
      overrun:
        allowed.profit && allowed.plan
          ? {
              count: overrun.length,
              amount: sum(overrun.map((p) => new Decimal(p.actual).minus(p.hpp ?? 0))),
            }
          : null,
      lowStock: stock ? { count: stock.count } : null,
    },
  }
}

/** The reports page, each area only for who may see it. */
export async function reportData(
  tx: Tx,
  period: ReportPeriod,
  allowed: {
    quotes: boolean
    leads: boolean
    cash: boolean
    receivables: boolean
    purchases: boolean
    projects: boolean
    projectValue: boolean
    profit: boolean
    plan: boolean
    stock: boolean
  },
) {
  const today = todayIn()
  const range = reportRange(today, period)
  // Sequential: one transaction runs one query at a time.
  const sales = allowed.quotes ? await salesReport(tx, range, today, allowed) : null
  const money =
    allowed.cash || allowed.receivables
      ? await moneyReport(tx, range, today, { ...allowed, projectValue: allowed.projectValue })
      : null
  const projectStats = allowed.projects
    ? await projectReport(tx, range, today, {
        value: allowed.projectValue,
        profit: allowed.profit,
        plan: allowed.plan,
        stock: allowed.stock,
      })
    : null
  return { today, range, sales, money, projects: projectStats }
}

export type ReportData = Awaited<ReturnType<typeof reportData>>
