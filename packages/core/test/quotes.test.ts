// Quote workflow against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createCustomer,
  createQuote,
  getQuote,
  listQuotes,
  type QuoteData,
  quoteInput,
  reviseQuote,
  transitionQuote,
  updateQuote,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenantA = `quote-a-${run}`
const tenantB = `quote-b-${run}`
const userId = `quote-user-${run}`
const actor = { userId, name: 'Quote Tester' }
let customerA = ''
let customerB = ''

const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantA, fn)
const asB = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantB, fn)

function input(customerId: string, overrides: Partial<Record<string, unknown>> = {}): QuoteData {
  return quoteInput.parse({
    customerId,
    subject: 'Handrail & tangga mezzanine gudang B',
    issueDate: '2026-12-07',
    validUntil: '2026-12-21',
    taxMode: 'ppn_dpp_nilai_lain',
    items: [
      { description: 'Handrail SS304', qty: '24', unit: 'm1', unitPrice: '1.250.000' },
      { description: 'Tangga baja', qty: '1', unit: 'ls', unitPrice: '18.500.000', discount: '' },
    ],
    ...overrides,
  })
}

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenantA, name: 'Tenant Alpha', slug: tenantA },
    { id: tenantB, name: 'CV Beta Baja', slug: tenantB },
  ])
  await admin
    .insert(schema.user)
    .values({ id: userId, name: 'Quote Tester', email: `${userId}@example.test` })
  customerA = (await asA((tx) => createCustomer(tx, { name: 'PT Sinar Baja Karawang' }))).id
  customerB = (await asB((tx) => createCustomer(tx, { name: 'PT Lain' }))).id
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenantA, tenantB]))
  await admin.delete(schema.user).where(inArray(schema.user.id, [userId]))
  await app.$client.end()
  await admin.$client.end()
})

describe('quotes', () => {
  it('numbers quotes per tenant with the company code', async () => {
    const first = await asA((tx) => createQuote(tx, input(customerA), { userId }))
    const second = await asA((tx) => createQuote(tx, input(customerA), { userId }))
    const otherTenant = await asB((tx) => createQuote(tx, input(customerB), { userId }))

    expect(first.number).toBe('0001/QUOTE/TA/XII/2026')
    expect(second.number).toBe('0002/QUOTE/TA/XII/2026')
    expect(otherTenant.number).toBe('0001/QUOTE/BB/XII/2026')
  })

  it('stores totals, line amounts and a customer snapshot', async () => {
    const quote = await asA((tx) => createQuote(tx, input(customerA), { userId }))
    expect(quote).toMatchObject({
      status: 'draft',
      subtotal: '48500000.00',
      taxBase: '44458333.00',
      tax: '5335000.00',
      total: '53835000.00',
      customerSnapshot: { name: 'PT Sinar Baja Karawang' },
    })
    expect(quote.items.map((i) => [i.position, i.amount])).toEqual([
      [1, '30000000.00'],
      [2, '18500000.00'],
    ])
  })

  it('never hands out the same number twice under concurrency', async () => {
    const created = await Promise.all(
      Array.from({ length: 8 }, () => asA((tx) => createQuote(tx, input(customerA), { userId }))),
    )
    const numbers = created.map((q) => q.number)
    expect(new Set(numbers).size).toBe(numbers.length)
  })

  it('refuses a customer from another tenant', async () => {
    await expect(asB((tx) => createQuote(tx, input(customerA), { userId }))).rejects.toMatchObject({
      code: 'invalid_input',
    })
  })

  it('hides quotes from other tenants', async () => {
    const quote = await asA((tx) => createQuote(tx, input(customerA), { userId }))
    await expect(asB((tx) => getQuote(tx, quote.id))).rejects.toMatchObject({ code: 'not_found' })
    const listB = await asB((tx) => listQuotes(tx))
    expect(listB.every((q) => q.id !== quote.id)).toBe(true)
  })

  it('edits drafts, locks sent quotes, and revises with the same base number', async () => {
    const draft = await asA((tx) => createQuote(tx, input(customerA), { userId }))
    const edited = await asA((tx) =>
      updateQuote(
        tx,
        draft.id,
        input(customerA, {
          subject: 'Revisi lingkup',
          items: [{ description: 'Kanopi', qty: '2', unit: 'unit', unitPrice: '5000000' }],
        }),
      ),
    )
    expect(edited).toMatchObject({ subject: 'Revisi lingkup', subtotal: '10000000.00' })
    expect(edited.items).toHaveLength(1)

    await expect(asA((tx) => transitionQuote(tx, draft.id, 'accept', actor))).rejects.toMatchObject(
      {
        code: 'invalid_state',
      },
    )
    const sent = await asA((tx) => transitionQuote(tx, draft.id, 'send', actor))
    expect(sent.status).toBe('sent')
    expect(sent.sentAt).not.toBeNull()
    await expect(asA((tx) => updateQuote(tx, draft.id, input(customerA)))).rejects.toMatchObject({
      code: 'invalid_state',
    })

    const rev1 = await asA((tx) => reviseQuote(tx, draft.id, { userId }))
    expect(rev1.number).toBe(`${draft.number} Rev.1`)
    expect(rev1).toMatchObject({ status: 'draft', revision: 1, subtotal: '10000000.00' })
    expect(rev1.items).toHaveLength(1)
    expect(rev1.revisions.map((r) => [r.revision, r.status])).toEqual([
      [1, 'draft'],
      [0, 'superseded'],
    ])

    const list = await asA((tx) => listQuotes(tx))
    expect(list.some((q) => q.id === draft.id)).toBe(false)
    expect(list.some((q) => q.id === rev1.id)).toBe(true)

    const accepted = await asA(async (tx) => {
      await transitionQuote(tx, rev1.id, 'send', actor)
      return transitionQuote(tx, rev1.id, 'accept', actor)
    })
    expect(accepted).toMatchObject({
      status: 'accepted',
      decisionSource: 'staff',
      decidedByName: 'Quote Tester',
    })
    await expect(asA((tx) => reviseQuote(tx, rev1.id, { userId }))).rejects.toMatchObject({
      code: 'invalid_state',
    })
  })

  it('validates input', () => {
    const bad = quoteInput.safeParse({
      customerId: customerA,
      subject: '',
      issueDate: '2026-12-07',
      validUntil: '2026-12-01',
      taxMode: 'ppn',
      items: [{ description: 'X', qty: '0', unit: 'm', unitPrice: '100', discount: '500' }],
    })
    expect(bad.success).toBe(false)
    const paths = bad.error?.issues.map((i) => i.path.join('.'))
    expect(paths).toEqual(
      expect.arrayContaining(['subject', 'items.0.qty', 'items.0.discount', 'validUntil']),
    )
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
