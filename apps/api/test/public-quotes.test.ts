import { addDays, todayIn } from '@fabrikasi/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, pdf, signUpWithTenant } from './helpers'

type Quote = {
  id: string
  number: string
  status: string
  link: { token: string; viewCount: number } | null
}
type Notifications = { items: { kind: string; body: string }[]; unreadCount: number }

let owner = ''
let stranger = ''
let quote: Quote

beforeAll(async () => {
  owner = await signUpWithTenant('link-owner')
  stranger = await signUpWithTenant('link-stranger')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Mitra Logam' } }),
    201,
  )
  const today = todayIn()
  const draft = await json<Quote>(
    call('/api/quotes', {
      method: 'POST',
      cookie: owner,
      body: {
        customerId: customer.id,
        subject: 'Rangka atap gudang',
        issueDate: today,
        validUntil: addDays(today, 14),
        taxMode: 'none',
        notes: 'Catatan internal rahasia',
        items: [{ description: 'Rangka WF', qty: '1', unit: 'ls', unitPrice: '75.000.000' }],
      },
    }),
    201,
  )
  expect(draft.link).toBeNull()
  quote = await json<Quote>(
    call(`/api/quotes/${draft.id}/transition`, {
      method: 'POST',
      cookie: owner,
      body: { action: 'send' },
    }),
  )
})

afterAll(cleanup)

describe('public quote link API', () => {
  it('hands the link only to members who may change quotes', async () => {
    // Whoever holds the token can accept or reject as the customer.
    const viewer = await addMember(owner, 'link-viewer', 'viewer')
    const finance = await addMember(owner, 'link-finance', 'finance')
    for (const cookie of [viewer, finance]) {
      const seen = await json<Quote>(call(`/api/quotes/${quote.id}`, { cookie }))
      expect(seen.link).toMatchObject({ token: null, viewCount: expect.any(Number) })
      expect(JSON.stringify(seen)).not.toContain(quote.link?.token ?? '-')
    }
    const edited = await json<Quote>(call(`/api/quotes/${quote.id}`, { cookie: owner }))
    expect(edited.link?.token).toBe(quote.link?.token)
  })

  it('gives a sent quote a link that works without signing in', async () => {
    expect(quote.link?.token).toBeTruthy()
    const view = await json<{ state: string; quote: { number: string } }>(
      call(`/api/public/quotes/${quote.link?.token}`),
    )
    expect(view).toMatchObject({ state: 'ready', quote: { number: quote.number } })
    expect(JSON.stringify(view)).not.toContain('rahasia')

    expect(await json(call('/api/public/quotes/bukan-token'))).toEqual({ state: 'invalid' })
  })

  it('prints the quote as PDF for staff and through the link', async () => {
    const staff = await pdf(call(`/api/quotes/${quote.id}/pdf`, { cookie: owner }))
    expect(staff.name).toBe(`Penawaran ${quote.number.replaceAll('/', '-')}.pdf`)
    await pdf(call(`/api/public/quotes/${quote.link?.token}/pdf`))
    expect((await call('/api/public/quotes/bukan-token/pdf')).status).toBe(404)
    expect((await call(`/api/quotes/${quote.id}/pdf`, { cookie: stranger })).status).toBe(404)
  })

  it('does not count staff opening the link', async () => {
    await json(call(`/api/public/quotes/${quote.link?.token}`, { cookie: owner }))
    const detail = await json<Quote>(call(`/api/quotes/${quote.id}`, { cookie: owner }))
    expect(detail.link?.viewCount).toBe(1)
  })

  it('takes the customer decision and notifies the team', async () => {
    const path = `/api/public/quotes/${quote.link?.token}/decision`
    await json(call(path, { method: 'POST', body: { decision: 'accept', revision: 0 } }), 400)
    const answered = await json<{ quote: { status: string; decidedByName: string } }>(
      call(path, {
        method: 'POST',
        body: { decision: 'accept', revision: 0, name: 'Ir. Hendra' },
      }),
    )
    expect(answered.quote).toMatchObject({ status: 'accepted', decidedByName: 'Ir. Hendra' })
    await json(
      call(path, { method: 'POST', body: { decision: 'reject', revision: 0, name: 'X Y' } }),
      409,
    )
    await json(
      call('/api/public/quotes/bukan-token/decision', {
        method: 'POST',
        body: { decision: 'accept', revision: 0, name: 'X Y' },
      }),
      404,
    )

    const inbox = await json<Notifications>(call('/api/notifications', { cookie: owner }))
    expect(inbox.unreadCount).toBe(2)
    expect(inbox.items.map((n) => n.kind)).toEqual(['quote_accepted', 'quote_viewed'])
    await json(call('/api/notifications/seen', { method: 'POST', cookie: owner }))
    expect(
      (await json<Notifications>(call('/api/notifications', { cookie: owner }))).unreadCount,
    ).toBe(0)

    const other = await json<Notifications>(call('/api/notifications', { cookie: stranger }))
    expect(other.items).toEqual([])
  })

  it('keeps link management inside the tenant', async () => {
    await json(
      call(`/api/quotes/${quote.id}/link`, { method: 'POST', cookie: stranger, body: {} }),
      404,
    )
    const reset = await json<Quote>(
      call(`/api/quotes/${quote.id}/link`, {
        method: 'POST',
        cookie: owner,
        body: { reset: true },
      }),
    )
    expect(reset.link?.token).not.toBe(quote.link?.token)
    expect(await json(call(`/api/public/quotes/${quote.link?.token}`))).toEqual({
      state: 'invalid',
    })
  })
})
