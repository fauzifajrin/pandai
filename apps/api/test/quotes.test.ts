import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUpWithTenant } from './helpers'

type Quote = { id: string; number: string; status: string; total: string; revision: number }

let owner = ''
let stranger = ''
let customerId = ''

const body = () => ({
  customerId,
  subject: 'Kanopi carport',
  issueDate: '2026-12-07',
  validUntil: '2026-12-21',
  taxMode: 'ppn_dpp_nilai_lain',
  items: [{ description: 'Kanopi baja ringan', qty: '18', unit: 'm²', unitPrice: '650.000' }],
})

beforeAll(async () => {
  owner = await signUpWithTenant('quote-owner')
  stranger = await signUpWithTenant('quote-stranger')
  customerId = (
    await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Karawang' } }),
      201,
    )
  ).id
})

afterAll(cleanup)

describe('quotes API', () => {
  it('serves defaults for a new quote', async () => {
    const defaults = await json<{ taxMode: string; issueDate: string }>(
      call('/api/quotes/defaults', { cookie: owner }),
    )
    expect(defaults.taxMode).toBe('ppn_dpp_nilai_lain')
    expect(defaults.issueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('runs the quote lifecycle', async () => {
    const quote = await json<Quote>(
      call('/api/quotes', { method: 'POST', cookie: owner, body: body() }),
      201,
    )
    // 18 × 650.000 = 11.700.000; DPP nilai lain 10.725.000; PPN 12% = 1.287.000
    expect(quote).toMatchObject({
      number: '0001/QUOTE/QOT/XII/2026', // code from "CV quote-owner Teknik"
      status: 'draft',
      total: '12987000.00',
    })

    const sent = await json<Quote>(
      call(`/api/quotes/${quote.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'send' },
      }),
    )
    expect(sent.status).toBe('sent')

    const editSent = await call(`/api/quotes/${quote.id}`, {
      method: 'PUT',
      cookie: owner,
      body: body(),
    })
    expect(editSent.status).toBe(409)

    const rev = await json<Quote>(
      call(`/api/quotes/${quote.id}/revise`, { method: 'POST', cookie: owner }),
      201,
    )
    expect(rev).toMatchObject({ number: `${quote.number} Rev.1`, status: 'draft', revision: 1 })

    const list = await json<Quote[]>(call('/api/quotes', { cookie: owner }))
    expect(list.map((q) => q.id)).toEqual([rev.id])
    const drafts = await json<Quote[]>(call('/api/quotes?status=superseded', { cookie: owner }))
    expect(drafts.map((q) => q.id)).toEqual([quote.id])
  })

  it('hides quotes from other tenants', async () => {
    const quote = await json<Quote>(
      call('/api/quotes', { method: 'POST', cookie: owner, body: body() }),
      201,
    )
    expect((await call(`/api/quotes/${quote.id}`, { cookie: stranger })).status).toBe(404)
    expect(await json<Quote[]>(call('/api/quotes', { cookie: stranger }))).toHaveLength(0)
    const steal = await call('/api/quotes', { method: 'POST', cookie: stranger, body: body() })
    expect(steal.status).toBe(422)
  })

  it('rejects invalid input and ids', async () => {
    const bad = await call('/api/quotes', {
      method: 'POST',
      cookie: owner,
      body: { ...body(), items: [] },
    })
    expect(bad.status).toBe(400)
    expect((await call('/api/quotes/not-a-uuid', { cookie: owner })).status).toBe(400)
  })
})
