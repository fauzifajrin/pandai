import { addDays, todayIn } from '@fabrikasi/core/numbering'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUpWithTenant } from './helpers'

type Lead = {
  id: string
  name: string
  company: string | null
  stage: string
  followUpOn: string | null
  customerId: string | null
  quoteBaseNumber: string | null
  lostReason: string | null
  quote: { id: string; number: string; status: string } | null
  notes: { kind: string; fromStage: string | null; toStage: string | null; body: string | null }[]
}
type LeadList = { rows: Lead[]; counts: Record<string, number> }

let owner = ''
let estimator = ''
let field = ''
let viewer = ''
let stranger = ''
const today = todayIn()

const lead = (extra: Record<string, unknown> = {}) => ({
  name: 'Pak Budi',
  company: 'PT Water Karawang',
  phone: '0812-3456-7890',
  location: 'KIIC Karawang',
  jobType: 'Railing SUS 304',
  quantity: '24 m, tinggi 1,1 m',
  estimatedValue: '45.000.000',
  source: 'whatsapp',
  ...extra,
})

const quoteBody = (customerId: string) => ({
  customerId,
  subject: 'Railing SUS 304',
  issueDate: today,
  validUntil: addDays(today, 14),
  taxMode: 'ppn_dpp_nilai_lain',
  items: [{ description: 'Railing SUS 304', qty: '24', unit: 'm', unitPrice: '1.850.000' }],
})

beforeAll(async () => {
  owner = await signUpWithTenant('lead-owner')
  estimator = await addMember(owner, 'lead-estimator', 'estimator')
  field = await addMember(owner, 'lead-field', 'field')
  viewer = await addMember(owner, 'lead-viewer', 'viewer')
  stranger = await signUpWithTenant('lead-stranger')
})

afterAll(cleanup)

describe('leads API', () => {
  it('records a lead with a created entry, and lists it as open', async () => {
    const created = await json<Lead>(
      call('/api/leads', { method: 'POST', cookie: owner, body: lead() }),
      201,
    )
    expect(created.stage).toBe('new')
    expect(created.notes.map((n) => n.kind)).toEqual(['created'])

    const list = await json<LeadList>(call('/api/leads', { cookie: owner }))
    expect(list.rows.map((r) => r.id)).toContain(created.id)
    expect(list.counts.new).toBe(1)
    const closed = await json<LeadList>(call('/api/leads?view=closed', { cookie: owner }))
    expect(closed.rows).toHaveLength(0)
  })

  it('lets estimators edit, viewers only read, and field staff not see leads', async () => {
    await json(call('/api/leads', { method: 'POST', cookie: estimator, body: lead() }), 201)
    await json(call('/api/leads', { cookie: viewer }))
    const denied = await call('/api/leads', { method: 'POST', cookie: viewer, body: lead() })
    expect(denied.status).toBe(403)
    expect((await call('/api/leads', { cookie: field })).status).toBe(403)
  })

  it('keeps leads inside their tenant', async () => {
    const mine = await json<Lead>(
      call('/api/leads', { method: 'POST', cookie: owner, body: lead({ name: 'Rahasia' }) }),
      201,
    )
    expect((await call(`/api/leads/${mine.id}`, { cookie: stranger })).status).toBe(404)
    const theirs = await json<LeadList>(call('/api/leads?view=all', { cookie: stranger }))
    expect(theirs.rows).toHaveLength(0)
  })

  it('refuses an assignee from outside the team', async () => {
    const res = await call('/api/leads', {
      method: 'POST',
      cookie: owner,
      body: lead({ assignedTo: 'not-a-member' }),
    })
    expect(res.status).toBe(422)
  })

  it('moves through stages, logs notes and needs a reason to lose', async () => {
    const l = await json<Lead>(
      call('/api/leads', { method: 'POST', cookie: owner, body: lead() }),
      201,
    )
    const contacted = await json<Lead>(
      call(`/api/leads/${l.id}/stage`, {
        method: 'POST',
        cookie: owner,
        body: { stage: 'contacted' },
      }),
    )
    expect(contacted.stage).toBe('contacted')
    expect(contacted.notes[0]).toMatchObject({
      kind: 'stage',
      fromStage: 'new',
      toStage: 'contacted',
    })

    // Penawaran is reached by making the quote, not by hand.
    const quoted = await call(`/api/leads/${l.id}/stage`, {
      method: 'POST',
      cookie: owner,
      body: { stage: 'quoted' },
    })
    expect(quoted.status).toBe(409)

    const noReason = await call(`/api/leads/${l.id}/stage`, {
      method: 'POST',
      cookie: owner,
      body: { stage: 'lost' },
    })
    expect(noReason.status).toBe(400)

    const follow = addDays(today, 2)
    const noted = await json<Lead>(
      call(`/api/leads/${l.id}/notes`, {
        method: 'POST',
        cookie: owner,
        body: { body: 'Minta survey hari Kamis', followUpOn: follow },
      }),
    )
    expect(noted.followUpOn).toBe(follow)
    expect(noted.notes[0]).toMatchObject({ kind: 'note', body: 'Minta survey hari Kamis' })

    const lost = await json<Lead>(
      call(`/api/leads/${l.id}/stage`, {
        method: 'POST',
        cookie: owner,
        body: { stage: 'lost', note: 'Harga kemahalan' },
      }),
    )
    expect(lost.stage).toBe('lost')
    expect(lost.lostReason).toBe('Harga kemahalan')

    expect((await call(`/api/leads/${l.id}`, { method: 'DELETE', cookie: owner })).status).toBe(204)
  })

  it('turns a lead into a customer and a quote, and wins it when the quote is accepted', async () => {
    const l = await json<Lead>(
      call('/api/leads', { method: 'POST', cookie: owner, body: lead() }),
      201,
    )
    const converted = await json<Lead>(
      call(`/api/leads/${l.id}/customer`, { method: 'POST', cookie: owner }),
    )
    expect(converted.customerId).toBeTruthy()
    const customers = await json<{ id: string; name: string; contactName: string | null }[]>(
      call('/api/customers', { cookie: owner }),
    )
    expect(customers.find((c) => c.id === converted.customerId)).toMatchObject({
      name: 'PT Water Karawang',
      contactName: 'Pak Budi',
    })
    // Converting twice reuses the same customer.
    const again = await json<Lead>(
      call(`/api/leads/${l.id}/customer`, { method: 'POST', cookie: owner }),
    )
    expect(again.customerId).toBe(converted.customerId)

    const quote = await json<{ id: string; number: string }>(
      call(`/api/quotes?lead=${l.id}`, {
        method: 'POST',
        cookie: owner,
        body: quoteBody(converted.customerId ?? ''),
      }),
      201,
    )
    const quoted = await json<Lead>(call(`/api/leads/${l.id}`, { cookie: owner }))
    expect(quoted.stage).toBe('quoted')
    expect(quoted.quote).toMatchObject({ id: quote.id, status: 'draft' })

    // A lead with a quote stays as history.
    expect((await call(`/api/leads/${l.id}`, { method: 'DELETE', cookie: owner })).status).toBe(409)

    for (const action of ['send', 'accept']) {
      await json(
        call(`/api/quotes/${quote.id}/transition`, {
          method: 'POST',
          cookie: owner,
          body: { action },
        }),
      )
    }
    const won = await json<Lead>(call(`/api/leads/${l.id}`, { cookie: owner }))
    expect(won.stage).toBe('won')
    expect(won.notes[0]).toMatchObject({ toStage: 'won', body: 'Penawaran disetujui' })
    expect(won.quote?.status).toBe('accepted')
  })

  it('wins the lead when the customer accepts on the public link', async () => {
    const l = await json<Lead>(
      call('/api/leads', { method: 'POST', cookie: owner, body: lead() }),
      201,
    )
    const { customerId } = await json<Lead>(
      call(`/api/leads/${l.id}/customer`, { method: 'POST', cookie: owner }),
    )
    const quote = await json<{ id: string }>(
      call(`/api/quotes?lead=${l.id}`, {
        method: 'POST',
        cookie: owner,
        body: quoteBody(customerId ?? ''),
      }),
      201,
    )
    await json(
      call(`/api/quotes/${quote.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'send' },
      }),
    )
    const { link } = await json<{ link: { token: string } }>(
      call(`/api/quotes/${quote.id}`, { cookie: owner }),
    )
    await json(
      call(`/api/public/quotes/${link.token}/decision`, {
        method: 'POST',
        body: { decision: 'accept', revision: 0, name: 'Pak Budi' },
      }),
    )
    const won = await json<Lead>(call(`/api/leads/${l.id}`, { cookie: owner }))
    expect(won.stage).toBe('won')
  })

  it('unlinks a lead from a customer that gets deleted', async () => {
    const l = await json<Lead>(
      call('/api/leads', { method: 'POST', cookie: owner, body: lead() }),
      201,
    )
    const { customerId } = await json<Lead>(
      call(`/api/leads/${l.id}/customer`, { method: 'POST', cookie: owner }),
    )
    expect(
      (await call(`/api/customers/${customerId}`, { method: 'DELETE', cookie: owner })).status,
    ).toBe(204)
    const after = await json<Lead>(call(`/api/leads/${l.id}`, { cookie: owner }))
    expect(after.customerId).toBeNull()
  })

  it('lists due follow-ups on the dashboard for roles that see leads', async () => {
    const due = await json<Lead>(
      call('/api/leads', {
        method: 'POST',
        cookie: owner,
        body: lead({ name: 'Bu Sari', company: null, followUpOn: addDays(today, -1) }),
      }),
      201,
    )
    await json(
      call('/api/leads', {
        method: 'POST',
        cookie: owner,
        body: lead({ name: 'Nanti saja', followUpOn: addDays(today, 3) }),
      }),
      201,
    )
    const dash = await json<{ leadFollowUps: { id: string }[] | null }>(
      call('/api/dashboard', { cookie: owner }),
    )
    expect(dash.leadFollowUps?.map((l) => l.id)).toEqual([due.id])
    const fieldDash = await json<{ leadFollowUps: unknown }>(
      call('/api/dashboard', { cookie: field }),
    )
    expect(fieldDash.leadFollowUps).toBeNull()
  })
})
