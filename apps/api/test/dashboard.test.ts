import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUpWithTenant } from './helpers'

type Dashboard = {
  today: string
  cash: { balance: string; todayIn: string; todayOut: string; transactionsToday: number } | null
  receivables: { receivable: { amount: string; count: number } } | null
  projects: { active: number; byStatus: Record<string, number>; late: number } | null
  profit:
    | {
        id: string
        contractValue: string
        actual: string
        hpp: string | null
        margin: string
        marginPercent: string | null
      }[]
    | null
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())

let owner = ''
let field = ''
let estimator = ''
let projectId = ''
let customerId = ''

beforeAll(async () => {
  owner = await signUpWithTenant('dash-owner')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Dasbor' } }),
    201,
  )
  const project = await json<{ id: string }>(
    call('/api/projects', {
      method: 'POST',
      cookie: owner,
      body: {
        name: 'Rangka mezzanine',
        customerId: customer.id,
        contractValue: '10.000.000',
        taxMode: 'none',
        targetDate: '2020-01-31',
        terms: [],
      },
    }),
    201,
  )
  projectId = project.id
  customerId = customer.id
  const [account] = await json<{ id: string }[]>(call('/api/cash/accounts', { cookie: owner }))
  const categories = await json<{ id: string; direction: string }[]>(
    call('/api/cash/categories', { cookie: owner }),
  )
  const category = (direction: string) => categories.find((c) => c.direction === direction)?.id
  for (const body of [
    { direction: 'in', amount: '5.000.000', description: 'Modal', categoryId: category('in') },
    {
      direction: 'out',
      amount: '2.000.000',
      description: 'Besi WF',
      categoryId: category('out'),
      projectId,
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
  field = await addMember(owner, 'dash-field', 'field')
  estimator = await addMember(owner, 'dash-estimator', 'estimator')
})

afterAll(cleanup)

describe('dashboard API', () => {
  it('gives the owner every card and profit per project', async () => {
    const d = await json<Dashboard>(call('/api/dashboard', { cookie: owner }))
    expect(d.today).toBe(today)
    expect(d.cash).toMatchObject({
      balance: '3000000.00',
      todayIn: '5000000.00',
      todayOut: '2000000.00',
      transactionsToday: 2,
    })
    expect(d.receivables?.receivable).toEqual({ amount: '0.00', count: 0 })
    expect(d.projects).toMatchObject({ active: 1, late: 1, byStatus: { preparation: 1 } })
    expect(d.profit).toEqual([
      expect.objectContaining({
        id: projectId,
        contractValue: '10000000.00',
        actual: '2000000.00',
        hpp: null,
        margin: '8000000.00',
        marginPercent: '80.0',
      }),
    ])
  })

  it('shows field staff and estimators only what their role allows', async () => {
    const f = await json<Dashboard>(call('/api/dashboard', { cookie: field }))
    expect(f.cash).toBeNull()
    expect(f.receivables).toBeNull()
    expect(f.profit).toBeNull()
    expect(f.projects?.active).toBe(1)
    const e = await json<Dashboard>(call('/api/dashboard', { cookie: estimator }))
    expect(e.cash).toBeNull()
    expect(e.profit).toBeNull()
    expect(e.projects?.active).toBe(1)
  })
})

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

type Snapshot = {
  aging: { total: string; urgent: unknown[] } | null
  running: { id: string; progress: number | null; targetDate: string | null }[] | null
  quotes: { waiting: number; expired: number; rows: { id: string }[] } | null
  lowStock: { count: number; rows: { name: string }[] } | null
}
type Trend = {
  cash: {
    months: { month: string; in: string; out: string }[]
    totalIn: string
    totalOut: string
    net: string
    categories: { name: string; amount: string }[]
  } | null
  quotes: {
    count: number
    drafts: number
    decided: number
    winRate: string | null
    byOutcome: Record<string, { count: number; amount: string }>
  } | null
}

describe('dashboard lists and trends', () => {
  let waitingId = ''

  beforeAll(async () => {
    const quote = async (issueDate: string, validUntil: string, actions: string[]) => {
      const q = await json<{ id: string }>(
        call('/api/quotes', {
          method: 'POST',
          cookie: owner,
          body: {
            customerId,
            subject: 'Kanopi',
            issueDate,
            validUntil,
            taxMode: 'none',
            items: [{ description: 'Kanopi', qty: '1', unit: 'ls', unitPrice: '1.000.000' }],
          },
        }),
        201,
      )
      for (const action of actions) {
        await json(
          call(`/api/quotes/${q.id}/transition`, {
            method: 'POST',
            cookie: owner,
            body: { action },
          }),
        )
      }
      return q.id
    }
    waitingId = await quote(today, addDays(today, 14), ['send'])
    await quote(addDays(today, -20), addDays(today, -1), ['send'])
    await quote(today, addDays(today, 14), ['send', 'accept'])
    await quote(today, addDays(today, 14), [])
    await json(
      call(`/api/field/projects/${projectId}/updates`, {
        method: 'POST',
        cookie: owner,
        body: { date: today, percent: 40 },
      }),
      201,
    )
    await json(
      call('/api/stock', {
        method: 'POST',
        cookie: owner,
        body: { name: 'Hollow 40x40', unit: 'btg', minQty: '10' },
      }),
      201,
    )
  })

  it('lists running projects, quotes waiting for an answer and low stock', async () => {
    const d = await json<Snapshot>(call('/api/dashboard', { cookie: owner }))
    expect(d.running).toEqual([
      expect.objectContaining({ id: projectId, progress: 40, targetDate: '2020-01-31' }),
    ])
    expect(d.quotes).toMatchObject({ waiting: 1, expired: 1 })
    expect(d.quotes?.rows.map((r) => r.id)).toEqual([waitingId])
    expect(d.lowStock).toMatchObject({ count: 1, rows: [{ name: 'Hollow 40x40' }] })
    expect(d.aging).toMatchObject({ total: '0.00', urgent: [] })
  })

  it('sums money in and out per month and quote outcomes', async () => {
    const t = await json<Trend>(call('/api/dashboard/trend', { cookie: owner }))
    expect(t.cash?.months).toHaveLength(12)
    expect(t.cash?.months.at(-1)).toEqual({
      month: today.slice(0, 7),
      in: '5000000.00',
      out: '2000000.00',
    })
    expect(t.cash).toMatchObject({
      totalIn: '5000000.00',
      totalOut: '2000000.00',
      net: '3000000.00',
    })
    expect(t.cash?.categories).toEqual([{ name: expect.any(String), amount: '2000000.00' }])
    // Accepted, waiting and expired are sent; the expired one counts as an outcome.
    expect(t.quotes).toMatchObject({
      count: 3,
      drafts: 1,
      decided: 2,
      winRate: '50.0',
      byOutcome: {
        accepted: { count: 1, amount: '1000000.00' },
        waiting: { count: 1 },
        expired: { count: 1 },
        rejected: { count: 0 },
      },
    })
    const six = await json<Trend>(call('/api/dashboard/trend?months=6', { cookie: owner }))
    expect(six.cash?.months).toHaveLength(6)
    expect((await call('/api/dashboard/trend?months=7', { cookie: owner })).status).toBe(400)
  })

  it('keeps each part to the roles that may see it', async () => {
    const f = await json<Trend>(call('/api/dashboard/trend', { cookie: field }))
    expect(f).toMatchObject({ cash: null, quotes: null })
    const fd = await json<Snapshot>(call('/api/dashboard', { cookie: field }))
    expect(fd).toMatchObject({ quotes: null, aging: null })
    expect(fd.running).toHaveLength(1)
    expect(fd.lowStock?.count).toBe(1)
    const e = await json<Trend>(call('/api/dashboard/trend', { cookie: estimator }))
    expect(e.cash).toBeNull()
    expect(e.quotes?.count).toBe(3)
  })
})
