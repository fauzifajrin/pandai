// Public quote links against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  addDays,
  createCustomer,
  createQuote,
  createQuoteLink,
  decideQuote,
  getPublicQuote,
  getQuote,
  listNotifications,
  markNotificationsSeen,
  quoteDecisionInput,
  quoteInput,
  resolveQuoteLink,
  reviseQuote,
  todayIn,
  transitionQuote,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenantA = `link-a-${run}`
const tenantB = `link-b-${run}`
const userId = `link-user-${run}`
const actor = { userId, name: 'Staf Penjualan' }
let customerId = ''

const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantA, fn)
const asB = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantB, fn)

const today = todayIn()

async function sentQuote(dates = { issueDate: today, validUntil: addDays(today, 14) }) {
  return asA(async (tx) => {
    const draft = await createQuote(
      tx,
      quoteInput.parse({
        customerId,
        subject: 'Pagar BRC kawasan pabrik',
        ...dates,
        taxMode: 'ppn_dpp_nilai_lain',
        notes: 'Margin tipis, jangan diskon lagi',
        items: [{ description: 'Pagar BRC', qty: '120', unit: 'm1', unitPrice: '450.000' }],
      }),
      { userId },
    )
    return transitionQuote(tx, draft.id, 'send', actor)
  })
}

const decision = (input: Record<string, unknown>) =>
  quoteDecisionInput.parse({ name: 'Budi Santoso', revision: 0, ...input })

async function linkOf(quoteId: string) {
  const quote = await asA((tx) => getQuote(tx, quoteId))
  if (!quote.link) throw new Error('quote has no link')
  return quote.link.token
}

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenantA, name: 'CV Link Alpha', slug: tenantA },
    { id: tenantB, name: 'CV Link Beta', slug: tenantB },
  ])
  await admin.insert(schema.user).values({ id: userId, name: 'Staf', email: `${userId}@x.test` })
  customerId = (await asA((tx) => createCustomer(tx, { name: 'PT Kawasan Industri' }))).id
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenantA, tenantB]))
  await admin.delete(schema.user).where(inArray(schema.user.id, [userId]))
  await app.$client.end()
  await admin.$client.end()
})

describe('public quote links', () => {
  it('creates a link on send and resolves it without a tenant', async () => {
    const quote = await sentQuote()
    expect(quote.link?.token).toMatch(/^[A-Za-z0-9_-]{32}$/)

    const resolved = await resolveQuoteLink(app, quote.link?.token ?? '')
    expect(resolved).toEqual({ tenantId: tenantA, baseNumber: quote.baseNumber })
    expect(await resolveQuoteLink(app, 'tidak-ada')).toBeNull()

    // Without a tenant, RLS still hides the table itself.
    expect(await app.select().from(schema.quoteLinks)).toEqual([])
    expect(await asB((tx) => tx.select().from(schema.quoteLinks))).toEqual([])
  })

  it('refuses a link for a draft and replaces the token on reset', async () => {
    const draft = await asA((tx) =>
      createQuote(
        tx,
        quoteInput.parse({
          customerId,
          subject: 'Draft',
          issueDate: today,
          validUntil: today,
          taxMode: 'none',
          items: [{ description: 'X', qty: '1', unit: 'ls', unitPrice: '1000' }],
        }),
        { userId },
      ),
    )
    await expect(
      asA((tx) => createQuoteLink(tx, draft.id, { userId, reset: false })),
    ).rejects.toMatchObject({ code: 'invalid_state' })

    const quote = await sentQuote()
    const old = await linkOf(quote.id)
    const same = await asA((tx) => createQuoteLink(tx, quote.id, { userId, reset: false }))
    expect(same.link?.token).toBe(old)
    const reset = await asA((tx) => createQuoteLink(tx, quote.id, { userId, reset: true }))
    expect(reset.link?.token).not.toBe(old)
    expect(await resolveQuoteLink(app, old)).toBeNull()
  })

  it('shows the customer a safe view and notifies the team once on first view', async () => {
    const quote = await sentQuote()
    const view = await asA((tx) => getPublicQuote(tx, quote.baseNumber, { recordView: true }))
    expect(view.state).toBe('ready')
    if (view.state !== 'ready') return
    expect(view.company.name).toBe('CV Link Alpha')
    expect(view.quote).toMatchObject({ number: quote.number, status: 'sent', expired: false })
    expect(view.quote.items).toHaveLength(1)
    expect(JSON.stringify(view)).not.toContain('Margin tipis')

    await asA((tx) => getPublicQuote(tx, quote.baseNumber, { recordView: true }))
    await asA((tx) => getPublicQuote(tx, quote.baseNumber, { recordView: false }))
    const after = await asA((tx) => getQuote(tx, quote.id))
    expect(after.link?.viewCount).toBe(2)
    expect(after.customerViewedAt).not.toBeNull()

    const { items } = await asA((tx) => listNotifications(tx, { userId, roles: ['owner'] }, 100))
    expect(items.filter((n) => n.quoteId === quote.id).map((n) => n.kind)).toEqual(['quote_viewed'])
  })

  it('follows revisions and refuses an answer to an outdated one', async () => {
    const quote = await sentQuote()
    const rev1 = await asA((tx) => reviseQuote(tx, quote.id, { userId }))

    const pending = await asA((tx) => getPublicQuote(tx, quote.baseNumber, { recordView: true }))
    expect(pending.state).toBe('unavailable')
    await expect(
      asA((tx) => decideQuote(tx, quote.baseNumber, decision({ decision: 'accept' }))),
    ).rejects.toMatchObject({ message: expect.stringContaining('sedang diperbarui') })

    await asA((tx) => transitionQuote(tx, rev1.id, 'send', actor))
    const view = await asA((tx) => getPublicQuote(tx, quote.baseNumber, { recordView: false }))
    expect(view.state === 'ready' && view.quote.number).toBe(rev1.number)

    await expect(
      asA((tx) => decideQuote(tx, quote.baseNumber, decision({ decision: 'accept' }))),
    ).rejects.toMatchObject({ message: expect.stringContaining('sudah diperbarui') })
  })

  it('records the customer decision and notifies the team', async () => {
    const quote = await sentQuote()
    const answered = await asA((tx) =>
      decideQuote(
        tx,
        quote.baseNumber,
        decision({ decision: 'reject', note: 'Harga di atas budget' }),
      ),
    )
    expect(answered.state === 'ready' && answered.quote).toMatchObject({
      status: 'rejected',
      decidedByName: 'Budi Santoso',
    })
    const stored = await asA((tx) => getQuote(tx, quote.id))
    expect(stored).toMatchObject({
      status: 'rejected',
      decisionSource: 'customer',
      decisionNote: 'Harga di atas budget',
    })

    await expect(
      asA((tx) => decideQuote(tx, quote.baseNumber, decision({ decision: 'accept' }))),
    ).rejects.toMatchObject({ message: 'Penawaran ini sudah ditolak' })

    // A revision of a rejected quote starts clean.
    const rev1 = await asA((tx) => reviseQuote(tx, quote.id, { userId }))
    expect(rev1).toMatchObject({ decisionSource: null, decidedByName: null, decisionNote: null })

    const { items } = await asA((tx) => listNotifications(tx, { userId, roles: ['owner'] }, 100))
    const rejected = items.find((n) => n.quoteId === quote.id && n.kind === 'quote_rejected')
    expect(rejected?.body).toContain('oleh Budi Santoso: “Harga di atas budget”')
  })

  it('refuses an answer after the validity date', async () => {
    const quote = await sentQuote({
      issueDate: addDays(today, -30),
      validUntil: addDays(today, -1),
    })
    const view = await asA((tx) => getPublicQuote(tx, quote.baseNumber, { recordView: false }))
    expect(view.state === 'ready' && view.quote.expired).toBe(true)
    await expect(
      asA((tx) => decideQuote(tx, quote.baseNumber, decision({ decision: 'accept' }))),
    ).rejects.toMatchObject({ message: expect.stringContaining('Masa berlaku') })
  })

  it('counts unread notifications per member and tenant', async () => {
    const before = await asA((tx) => listNotifications(tx, { userId, roles: ['owner'] }))
    expect(before.unreadCount).toBeGreaterThan(0)
    expect(before.items.every((n) => n.unread)).toBe(true)

    await asA((tx) => markNotificationsSeen(tx, userId))
    const after = await asA((tx) => listNotifications(tx, { userId, roles: ['owner'] }))
    expect(after.unreadCount).toBe(0)
    expect(after.items.some((n) => n.unread)).toBe(false)

    const other = await asB((tx) => listNotifications(tx, { userId, roles: ['owner'] }))
    expect(other).toEqual({ items: [], unreadCount: 0 })
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
