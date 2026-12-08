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
