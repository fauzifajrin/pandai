import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUpWithTenant } from './helpers'

type Material = { id: string; code: string | null; price: string }
type Template = { id: string; code: string | null; name: string }
type Estimate = {
  id: string
  customerId: string | null
  version: {
    version: number
    locked: boolean
    hpp: string
    sellingPrice: string
    lines: { materialId: string | null; amount: string }[]
  }
  quotes: { id: string; number: string }[]
}

let owner = ''
let estimator = ''
let finance = ''
let field = ''
let customerId = ''

beforeAll(async () => {
  owner = await signUpWithTenant('est-owner')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Atap Jaya' } }),
    201,
  )
  customerId = customer.id
  estimator = await addMember(owner, 'est-estimator', 'estimator')
  finance = await addMember(owner, 'est-finance', 'finance')
  field = await addMember(owner, 'est-field', 'field')
})

afterAll(cleanup)

describe('estimasi HPP API', () => {
  let estimateId = ''

  it('serves the catalog to costing roles only and saves prices', async () => {
    const list = await json<Material[]>(call('/api/materials', { cookie: estimator }))
    const wf = list.find((m) => m.code === 'wf-150x75x5x7')
    expect(wf?.price).toBe('0.00')
    expect((await call('/api/materials', { cookie: field })).status).toBe(403)

    expect(
      (
        await call('/api/materials/prices', {
          method: 'PUT',
          cookie: finance,
          body: { prices: [{ id: wf?.id, price: '15.000' }] },
        })
      ).status,
    ).toBe(403)
    await json(
      call('/api/materials/prices', {
        method: 'PUT',
        cookie: estimator,
        body: { prices: [{ id: wf?.id, price: '15.000' }] },
      }),
    )
    const added = await json<Material>(
      call('/api/materials', {
        method: 'POST',
        cookie: estimator,
        body: {
          category: 'other',
          name: 'Atap UPVC',
          form: 'unit',
          unit: 'm²',
          priceBasis: 'unit',
          price: '185.000',
        },
      }),
      201,
    )
    expect(added.price).toBe('185000.00')
    const bad = await call('/api/materials', {
      method: 'POST',
      cookie: estimator,
      body: {
        category: 'wf',
        name: 'WF X',
        form: 'length',
        unit: 'batang',
        priceBasis: 'kg',
        price: '0',
      },
    })
    expect(bad.status).toBe(400)
  })

  it('creates an estimate from a starter template', async () => {
    const templates = await json<Template[]>(call('/api/estimate-templates', { cookie: estimator }))
    const canopy = templates.find((t) => t.code === 'canopy')
    const created = await json<{ id: string; number: string }>(
      call('/api/estimates', {
        method: 'POST',
        cookie: estimator,
        body: { name: 'Kanopi teras', kind: 'canopy', customerId: '', templateId: canopy?.id },
      }),
      201,
    )
    estimateId = created.id
    expect(created.number).toMatch(/^EST-\d{4}-001$/)
    const detail = await json<Estimate>(call(`/api/estimates/${estimateId}`, { cookie: finance }))
    expect(detail.version.version).toBe(1)
    expect(detail.version.lines.length).toBeGreaterThan(5)
    expect((await call(`/api/estimates/${estimateId}`, { cookie: field })).status).toBe(403)
  })

  it('saves the working version and turns it into a quote', async () => {
    const body = {
      name: 'Kanopi teras',
      kind: 'canopy',
      customerId,
      overheadPercent: '10',
      markupPercent: '20',
      roundingStep: 1000,
      lines: [
        {
          section: 'labor',
          description: 'Borongan pasang',
          basis: 'unit',
          qty: '1',
          unit: 'ls',
          unitPrice: '5.000.000',
        },
      ],
    }
    expect(
      (await call(`/api/estimates/${estimateId}`, { method: 'PUT', cookie: finance, body })).status,
    ).toBe(403)
    const saved = await json<Estimate>(
      call(`/api/estimates/${estimateId}`, { method: 'PUT', cookie: estimator, body }),
    )
    expect(saved.version).toMatchObject({ hpp: '5500000.00', sellingPrice: '6600000.00' })

    const quote = await json<{ id: string; number: string }>(
      call(`/api/estimates/${estimateId}/quote`, { method: 'POST', cookie: estimator, body: {} }),
      201,
    )
    const q = await json<{ subtotal: string; items: { description: string }[] }>(
      call(`/api/quotes/${quote.id}`, { cookie: owner }),
    )
    expect(q.subtotal).toBe('6600000.00')
    expect(q.items.map((i) => i.description)).toEqual(['Kanopi teras'])

    const locked = await call(`/api/estimates/${estimateId}`, {
      method: 'PUT',
      cookie: estimator,
      body,
    })
    expect(locked.status).toBe(409)
    const version = await json<{ version: number }>(
      call(`/api/estimates/${estimateId}/versions`, {
        method: 'POST',
        cookie: estimator,
        body: {},
      }),
      201,
    )
    expect(version.version).toBe(2)
    const v1 = await json<Estimate>(
      call(`/api/estimates/${estimateId}?version=1`, { cookie: owner }),
    )
    expect(v1.version.locked).toBe(true)
    expect(v1.quotes).toHaveLength(1)
  })

  it('saves a template, and only quote editors may make quotes', async () => {
    const template = await json<{ id: string }>(
      call(`/api/estimates/${estimateId}/template`, {
        method: 'POST',
        cookie: estimator,
        body: { name: 'Kanopi borongan', kind: 'canopy' },
      }),
      201,
    )
    const renamed = await call(`/api/estimate-templates/${template.id}`, {
      method: 'PUT',
      cookie: estimator,
      body: { name: 'Kanopi borongan v2', kind: 'canopy' },
    })
    expect(renamed.status).toBe(200)
    expect(
      (
        await call(`/api/estimates/${estimateId}/quote`, {
          method: 'POST',
          cookie: finance,
          body: {},
        })
      ).status,
    ).toBe(403)
    const list = await json<{ id: string; quotes: number }[]>(
      call('/api/estimates', { cookie: owner }),
    )
    expect(list.find((e) => e.id === estimateId)?.quotes).toBe(1)
    expect(
      (
        await call(`/api/estimate-templates/${template.id}`, {
          method: 'DELETE',
          cookie: estimator,
        })
      ).status,
    ).toBe(204)
  })
})
