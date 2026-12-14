import { reportRange, shiftMonths } from '@fabrikasi/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUpWithTenant } from './helpers'

type Report = {
  range: { from: string; to: string; prevFrom: string; prevTo: string; months: string[] }
  sales: { current: { sent: number; winRate: number | null } } | null
  money: {
    cash: {
      current: { in: string; out: string; kept: string }
      waterfall: { name: string; amount: string }[]
      trend: { month: string; in: number; out: number }[]
    } | null
    receivables: { unbilled: { count: number; projects: number; amount: string } | null } | null
  } | null
  projects: {
    counts: { active: number; late: number }
    onTrackRate: number | null
    completed: { count: number; onTime: number }
    contracts: { current: { count: number; amount: string } } | null
    margins: { id: string; marginPercent: number | null }[] | null
    gaps: { late: { count: number; value: string | null } }
  } | null
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())

let owner = ''
let field = ''
let estimator = ''
let doneId = ''

beforeAll(async () => {
  owner = await signUpWithTenant('report-owner')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Laporan' } }),
    201,
  )
  const project = (name: string, targetDate: string) =>
    json<{ id: string }>(
      call('/api/projects', {
        method: 'POST',
        cookie: owner,
        body: {
          name,
          customerId: customer.id,
          contractValue: '10.000.000',
          taxMode: 'none',
          targetDate,
          terms: [
            { label: 'DP', percent: '30' },
            { label: 'Pelunasan', percent: '70' },
          ],
        },
      }),
      201,
    )
  const late = await project('Kanopi terlambat', '2020-01-31')
  const done = await project('Pagar selesai', '2099-12-31')
  doneId = done.id
  await json(
    call(`/api/projects/${done.id}/status`, {
      method: 'POST',
      cookie: owner,
      body: { status: 'completed' },
    }),
  )
  const [account] = await json<{ id: string }[]>(call('/api/cash/accounts', { cookie: owner }))
  const categories = await json<{ id: string; direction: string }[]>(
    call('/api/cash/categories', { cookie: owner }),
  )
  const category = (direction: string) => categories.find((c) => c.direction === direction)?.id
  for (const body of [
    { direction: 'in', amount: '5.000.000', description: 'DP', categoryId: category('in') },
    {
      direction: 'out',
      amount: '2.000.000',
      description: 'Besi',
      categoryId: category('out'),
      projectId: late.id,
      costType: 'material',
    },
  ]) {
    await json(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: { ...body, accountId: account?.id, date: today },
      }),
      201,
    )
  }
  field = await addMember(owner, 'report-field', 'field')
  estimator = await addMember(owner, 'report-estimator', 'estimator')
})

afterAll(cleanup)

describe('report periods', () => {
  it('compares the period to date with the same stretch before', () => {
    expect(shiftMonths('2026-03-31', 1)).toBe('2026-02-28')
    expect(shiftMonths('2024-03-31', 1)).toBe('2024-02-29')
    expect(shiftMonths('2026-01-15', 1)).toBe('2025-12-15')
    expect(reportRange('2026-12-14', 'month')).toMatchObject({
      from: '2026-12-01',
      prevFrom: '2026-11-01',
      prevTo: '2026-11-14',
    })
    expect(reportRange('2026-11-14', 'quarter')).toMatchObject({
      from: '2026-10-01',
      prevFrom: '2026-07-01',
      prevTo: '2026-08-14',
    })
    const year = reportRange('2026-12-14', 'year')
    expect(year).toMatchObject({ from: '2026-01-01', prevFrom: '2025-01-01', prevTo: '2025-12-14' })
    expect(year.months).toHaveLength(12)
  })
})

describe('reports API', () => {
  it('gives the owner every area for each period', async () => {
    for (const period of ['month', 'quarter', 'year']) {
      const r = await json<Report>(call(`/api/reports?period=${period}`, { cookie: owner }))
      expect(r.range.to).toBe(today)
      expect(r.sales?.current.sent).toBe(0)
      expect(r.sales?.current.winRate).toBeNull()
      expect(r.money?.cash?.current).toEqual({
        in: '5000000.00',
        out: '2000000.00',
        kept: '3000000.00',
      })
      expect(r.money?.cash?.waterfall).toHaveLength(1)
      expect(r.money?.cash?.trend.at(-1)).toMatchObject({ in: 5_000_000, out: 2_000_000 })
      // Both termins of the finished project are still to bill.
      expect(r.money?.receivables?.unbilled).toEqual({
        count: 2,
        projects: 1,
        amount: '10000000.00',
      })
      expect(r.projects).toMatchObject({
        counts: { active: 1, late: 1 },
        onTrackRate: 0,
        completed: { count: 1, onTime: 1 },
        contracts: { current: { count: 2, amount: '20000000.00' } },
        gaps: { late: { count: 1, value: '10000000.00' } },
      })
      expect(r.projects?.margins?.map((m) => m.marginPercent)).toEqual([80])
      expect(r.projects?.margins?.some((m) => m.id === doneId)).toBe(false)
    }
  })

  it('refuses roles without reports, and hides money from estimators', async () => {
    await json(call('/api/reports', { cookie: field }), 403)
    const e = await call('/api/reports', { cookie: estimator })
    if (e.status === 200) {
      const r = (await e.json()) as Report
      expect(r.money).toBeNull()
      expect(r.projects?.contracts ?? null).toBeNull()
    } else {
      expect(e.status).toBe(403)
    }
  })
})
