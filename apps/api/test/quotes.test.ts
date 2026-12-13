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

    // Each revision in the history carries its own validity date (for its badge).
    await json(
      call(`/api/quotes/${rev.id}`, {
        method: 'PUT',
        cookie: owner,
        body: { ...body(), validUntil: '2027-01-31' },
      }),
    )
    const history = await json<{ revisions: { id: string; validUntil: string }[] }>(
      call(`/api/quotes/${quote.id}`, { cookie: owner }),
    )
    expect(history.revisions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: rev.id, validUntil: '2027-01-31' }),
        expect.objectContaining({ id: quote.id, validUntil: '2026-12-21' }),
      ]),
    )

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

  it('finds earlier lines with their prices, leaving out cancelled quotes', async () => {
    type Line = { description: string; unitPrice: string; quoteNumber: string; status: string }
    const make = (description: string, unitPrice: string, details?: string) =>
      json<Quote>(
        call('/api/quotes', {
          method: 'POST',
          cookie: owner,
          body: { ...body(), items: [{ description, details, qty: '12', unit: 'm', unitPrice }] },
        }),
        201,
      )
    const railing = await make(
      'Railing tangga SUS 304',
      '1.250.000',
      'Pipa 1,5 inch, finishing hairline',
    )
    const cancelled = await make('Railing balkon SUS 304', '999.000')
    await json(
      call(`/api/quotes/${cancelled.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'cancel' },
      }),
    )
    await make('Pagar 100% hollow', '450.000')

    const lines = (q: string, cookie = owner) =>
      json<Line[]>(call(`/api/quotes/items?q=${encodeURIComponent(q)}`, { cookie }))
    // Every word must appear, in the description, the details or the customer's name.
    expect(await lines('railing sus')).toEqual([
      expect.objectContaining({
        description: 'Railing tangga SUS 304',
        unitPrice: '1250000.00',
        quoteNumber: expect.stringMatching(/QOT/),
        status: 'draft',
      }),
    ])
    expect((await lines('hairline karawang'))[0]?.description).toBe('Railing tangga SUS 304')
    expect(await lines('railing kaca')).toEqual([])
    // % and _ are plain characters, not wildcards.
    expect((await lines('100%')).map((l) => l.description)).toEqual(['Pagar 100% hollow'])
    expect(await lines('_')).toEqual([])
    expect(await lines('railing', stranger)).toEqual([])
    expect((await call('/api/quotes/items', { cookie: owner })).status).toBe(400)
    expect(railing.status).toBe('draft')
  })
})
