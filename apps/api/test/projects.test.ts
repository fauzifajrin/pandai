import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUpWithTenant } from './helpers'

type Project = {
  id: string
  number: string
  status: string
  total: string
  customerId: string
  quote: { id: string; number: string } | null
  terms: { label: string; amount: string }[]
  activities: { kind: string; toStatus: string; actorName: string }[]
}

let owner = ''
let stranger = ''
let customerId = ''
let quoteId = ''

const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })
  .format(new Date())
  .slice(0, 4)

const body = (overrides: Record<string, unknown> = {}) => ({
  name: 'Kanopi carport',
  customerId,
  contractValue: '11.700.000',
  taxMode: 'ppn_dpp_nilai_lain',
  terms: [
    { label: 'DP', percent: '50' },
    { label: 'Pelunasan', percent: '50', note: 'setelah BAST' },
  ],
  ...overrides,
})

beforeAll(async () => {
  owner = await signUpWithTenant('project-owner')
  stranger = await signUpWithTenant('project-stranger')
  customerId = (
    await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Karawang' } }),
      201,
    )
  ).id
  const quote = await json<{ id: string }>(
    call('/api/quotes', {
      method: 'POST',
      cookie: owner,
      body: {
        customerId,
        subject: 'Kanopi carport',
        issueDate: '2026-12-07',
        validUntil: '2026-12-21',
        taxMode: 'ppn_dpp_nilai_lain',
        items: [{ description: 'Kanopi baja ringan', qty: '18', unit: 'm²', unitPrice: '650.000' }],
      },
    }),
    201,
  )
  quoteId = quote.id
  for (const action of ['send', 'accept']) {
    await json(
      call(`/api/quotes/${quoteId}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action },
      }),
    )
  }
})

afterAll(cleanup)

describe('projects API', () => {
  it('creates a project from an accepted quote', async () => {
    const defaults = await json<{ quote: { number: string; subtotal: string } | null }>(
      call(`/api/projects/defaults?quote=${quoteId}`, { cookie: owner }),
    )
    expect(defaults.quote).toMatchObject({ subtotal: '11700000.00' })

    const project = await json<Project>(
      call('/api/projects', { method: 'POST', cookie: owner, body: body({ quoteId }) }),
      201,
    )
    // Same money as the quote: DPP nilai lain 10.725.000, PPN 12% 1.287.000.
    expect(project).toMatchObject({
      number: `PRJ-${year}-001`,
      status: 'preparation',
      total: '12987000.00',
      quote: { id: quoteId, number: defaults.quote?.number },
    })
    expect(project.terms.map((t) => t.amount)).toEqual(['6493500.00', '6493500.00'])
    expect(project.activities[0]).toMatchObject({
      kind: 'created',
      actorName: 'User project-owner',
    })

    const again = await call('/api/projects', {
      method: 'POST',
      cookie: owner,
      body: body({ quoteId }),
    })
    expect(again.status).toBe(409)

    const quote = await json<{ project: { number: string } | null }>(
      call(`/api/quotes/${quoteId}`, { cookie: owner }),
    )
    expect(quote.project?.number).toBe(project.number)
  })

  it('validates termin and moves the stage', async () => {
    const bad = await call('/api/projects', {
      method: 'POST',
      cookie: owner,
      body: body({ terms: [{ label: 'DP', percent: '30' }] }),
    })
    expect(bad.status).toBe(400)

    const project = await json<Project>(
      call('/api/projects', { method: 'POST', cookie: owner, body: body({ terms: [] }) }),
      201,
    )
    const moved = await json<Project>(
      call(`/api/projects/${project.id}/status`, {
        method: 'POST',
        cookie: owner,
        body: { status: 'fabrication' },
      }),
    )
    expect(moved.status).toBe('fabrication')

    const active = await json<{ id: string }[]>(call('/api/projects', { cookie: owner }))
    expect(active.map((p) => p.id)).toContain(project.id)
    const done = await json<{ id: string }[]>(call('/api/projects?view=done', { cookie: owner }))
    expect(done).toEqual([])
  })

  it('hides projects from other tenants', async () => {
    const [project] = await json<{ id: string }[]>(
      call('/api/projects?view=all', { cookie: owner }),
    )
    const res = await call(`/api/projects/${project?.id}`, { cookie: stranger })
    expect(res.status).toBe(404)
    expect(await json<unknown[]>(call('/api/projects?view=all', { cookie: stranger }))).toEqual([])

    const unauthenticated = await call('/api/projects')
    expect(unauthenticated.status).toBe(401)
  })
})
