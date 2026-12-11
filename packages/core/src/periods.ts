/**
 * Calendar periods for filters and books: a month ("2026-02"), a quarter
 * ("2026-Q1") or a year ("2026"). Dates are ISO strings (YYYY-MM-DD), which
 * also sort as text.
 */
export type PeriodKind = 'month' | 'quarter' | 'year'
export type Period = { kind: PeriodKind; key: string; from: string; to: string }

export const periodKinds: PeriodKind[] = ['month', 'quarter', 'year']

const monthKey = /^(\d{4})-(0[1-9]|1[0-2])$/
const quarterKey = /^(\d{4})-Q([1-4])$/
const yearKey = /^(\d{4})$/
const isoDate = /^\d{4}-\d{2}-\d{2}$/

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

/** The period a key names, or null for anything else. */
export function parsePeriod(key: unknown): Period | null {
  if (typeof key !== 'string') return null
  let match = monthKey.exec(key)
  if (match) {
    const [y, m] = [Number(match[1]), Number(match[2])]
    return {
      kind: 'month',
      key,
      from: `${y}-${pad(m)}-01`,
      to: `${y}-${pad(m)}-${pad(lastDay(y, m))}`,
    }
  }
  match = quarterKey.exec(key)
  if (match) {
    const [y, q] = [Number(match[1]), Number(match[2])]
    const last = q * 3
    return {
      kind: 'quarter',
      key,
      from: `${y}-${pad(last - 2)}-01`,
      to: `${y}-${pad(last)}-${pad(lastDay(y, last))}`,
    }
  }
  match = yearKey.exec(key)
  if (match) return { kind: 'year', key, from: `${match[1]}-01-01`, to: `${match[1]}-12-31` }
  return null
}

export const isPeriodKey = (value: unknown): value is string => parsePeriod(value) !== null
export const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' && isoDate.test(value) && !Number.isNaN(Date.parse(value))

/** The month, quarter or year a date falls in. */
export function periodOf(kind: PeriodKind, date: string): Period {
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  const key =
    kind === 'month' ? `${y}-${pad(m)}` : kind === 'quarter' ? `${y}-Q${Math.ceil(m / 3)}` : `${y}`
  return parsePeriod(key) as Period
}

/** The same kind of period `by` steps earlier or later. */
export function shiftPeriod(period: Period, by: number): Period {
  const y = Number(period.from.slice(0, 4))
  const m = Number(period.from.slice(5, 7))
  const months = period.kind === 'month' ? 1 : period.kind === 'quarter' ? 3 : 12
  const d = new Date(Date.UTC(y, m - 1 + by * months, 1))
  return periodOf(period.kind, d.toISOString().slice(0, 10))
}

/**
 * The period before, to set this one against. While the period is still
 * running, only as far into it as today is into this one, so half a month
 * isn't weighed against a whole one.
 */
export function comparedPeriod(
  period: Period,
  today: string,
): { key: string; from: string; to: string } {
  const before = shiftPeriod(period, -1)
  if (today < period.from || today > period.to) return before
  const monthsIn =
    (Number(today.slice(0, 4)) - Number(period.from.slice(0, 4))) * 12 +
    Number(today.slice(5, 7)) -
    Number(period.from.slice(5, 7))
  const at = new Date(
    Date.UTC(Number(before.from.slice(0, 4)), Number(before.from.slice(5, 7)) - 1 + monthsIn, 1),
  )
  const y = at.getUTCFullYear()
  const m = at.getUTCMonth() + 1
  const day = Math.min(Number(today.slice(8, 10)), lastDay(y, m))
  return { key: before.key, from: before.from, to: `${y}-${pad(m)}-${pad(day)}` }
}

/** Whether an ISO date (or timestamp) falls within from..to, either end open. */
export function inRange(date: string | null | undefined, from?: string | null, to?: string | null) {
  if (!from && !to) return true
  if (!date) return false
  const day = date.slice(0, 10)
  return (!from || day >= from) && (!to || day <= to)
}
