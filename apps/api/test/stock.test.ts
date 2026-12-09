import { todayIn } from '@fabrikasi/core/numbering'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUpWithTenant } from './helpers'

type Movement = {
  id: string
  kind: string
  qty: string
  unitCost: string | null
  project: { id: string } | null
  purchase: { number: string } | null
}
type StockItem = {
  id: string
  name: string
  unit: string
  balance: string
  avgCost: string | null
  value: string | null
  movements: Movement[]
}
type StockList = {
  rows: { id: string; name: string; balance: string; low: boolean; avgCost: string | null }[]
  value: string | null
  low: number
}
type Offcut = {
  id: string
  description: string
  status: string
  usedProject: { id: string } | null
}

let owner = ''
let field = ''
let estimator = ''
let stranger = ''
let projectId = ''
let otherProjectId = ''
let vendorId = ''
const today = todayIn()

const createProject = async (name: string, customerId: string) =>
  (
    await json<{ id: string }>(
      call('/api/projects', {
        method: 'POST',
        cookie: owner,
        body: {
          name,
          customerId,
          contractValue: '50.000.000',
          taxMode: 'none',
          terms: [{ label: 'Pelunasan', percent: '100' }],
        },
      }),
      201,
    )
  ).id

const move = (id: string, body: Record<string, unknown>, cookie = owner) =>
  call(`/api/stock/${id}/movements`, { method: 'POST', cookie, body: { date: today, ...body } })

beforeAll(async () => {
  owner = await signUpWithTenant('stock-owner')
  field = await addMember(owner, 'stock-field', 'field')
  estimator = await addMember(owner, 'stock-estimator', 'estimator')
  stranger = await signUpWithTenant('stock-stranger')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Gudang' } }),
    201,
  )
  projectId = await createProject('Tangga WWTP', customer.id)
  otherProjectId = await createProject('Grating', customer.id)
  vendorId = (
    await json<{ id: string }>(
      call('/api/vendors', { method: 'POST', cookie: owner, body: { name: 'Toko Besi' } }),
      201,
    )
  ).id
})

afterAll(cleanup)

describe('stock API', () => {
  it('takes material for a project at the average cost and counts it as project material', async () => {
    const item = await json<StockItem>(
      call('/api/stock', {
        method: 'POST',
        cookie: owner,
        body: {
          name: 'Plat bordes 3 mm',
          unit: 'lbr',
          minQty: '2',
          openingQty: '4',
          openingCost: '800.000',
        },
      }),
      201,
    )
    expect(item).toMatchObject({ balance: '4.000', avgCost: '800000.00', value: '3200000.00' })
    await json(move(item.id, { kind: 'in', qty: '4', unitCost: '900.000' }), 201)

    const used = await json<StockItem>(
      move(item.id, { kind: 'use', qty: '3', projectId }, field),
      201,
    )
    expect(used.balance).toBe('5.000')
    // Field staff see quantities, not prices.
    expect(used.avgCost).toBeNull()
    expect(used.movements[0]).toMatchObject({ kind: 'use', qty: '-3.000', unitCost: null })

    const tooMuch = await move(item.id, { kind: 'use', qty: '6', projectId })
    expect(tooMuch.status).toBe(422)

    // Average of 4 × 800.000 and 4 × 900.000 = 850.000; 3 sheets = 2.550.000.
    const costs = await json<{ costs: { material: string }; fromStock: string; totalCost: string }>(
      call(`/api/projects/${projectId}/cash`, { cookie: owner }),
    )
    expect(costs).toMatchObject({ fromStock: '2550000.00', costs: { material: '2550000.00' } })

    // Bringing one back refunds the project at what it was charged.
    const returned = await json<StockItem>(
      move(item.id, { kind: 'return', qty: '1', projectId }),
      201,
    )
    expect(returned.movements[0]).toMatchObject({ kind: 'return', unitCost: '850000.00' })
    const after = await json<{ fromStock: string }>(
      call(`/api/projects/${projectId}/cash`, { cookie: owner }),
    )
    expect(after.fromStock).toBe('1700000.00')
    const overReturn = await move(item.id, { kind: 'return', qty: '3', projectId })
    expect(overReturn.status).toBe(422)
    const neverTook = await move(item.id, { kind: 'return', qty: '1', projectId: otherProjectId })
    expect(neverTook.status).toBe(422)

    const usage = await json<{ rows: { name: string; qty: string }[]; total: string }>(
      call(`/api/stock/project/${projectId}`, { cookie: owner }),
    )
    expect(usage.rows).toEqual([
      expect.objectContaining({ name: 'Plat bordes 3 mm', qty: '2.000' }),
    ])
    expect(usage.total).toBe('1700000.00')

    // A count of 2 sheets records the difference and flags it as low.
    const counted = await json<StockItem>(move(item.id, { kind: 'adjust', qty: '2' }), 201)
    expect(counted.balance).toBe('2.000')
    expect(counted.movements[0]).toMatchObject({ kind: 'adjust', qty: '-4.000' })
    const list = await json<StockList>(call('/api/stock', { cookie: owner }))
    expect(list.rows.find((r) => r.id === item.id)?.low).toBe(true)
    expect(list.low).toBe(1)

    // Undoing the count is fine; undoing stock that was already used is not.
    const undone = await json<StockItem>(
      call(`/api/stock/${item.id}/movements/${counted.movements[0]?.id}`, {
        method: 'DELETE',
        cookie: owner,
      }),
    )
    expect(undone.balance).toBe('6.000')
    const opening = undone.movements.find((m) => m.kind === 'in' && m.unitCost === '800000.00')
    await json(
      call(`/api/stock/${item.id}/movements/${opening?.id}`, { method: 'DELETE', cookie: owner }),
    )
    const second = undone.movements.find((m) => m.kind === 'in' && m.unitCost === '900000.00')
    const negative = await call(`/api/stock/${item.id}/movements/${second?.id}`, {
      method: 'DELETE',
      cookie: owner,
    })
    expect(negative.status).toBe(409)

    // Used on a project, so it can't be deleted any more.
    const remove = await call(`/api/stock/${item.id}`, { method: 'DELETE', cookie: owner })
    expect(remove.status).toBe(409)
  })

  it('puts goods from a warehouse PO into stock and refuses undoing them once used', async () => {
    const po = await json<{ id: string; items: { id: string }[] }>(
      call('/api/purchases', {
        method: 'POST',
        cookie: owner,
        body: {
          vendorId,
          projectId: null,
          issueDate: today,
          taxRate: '11',
          items: [
            {
              description: 'Siku 50 x 50 x 5',
              basis: 'kg',
              qty: '10',
              unit: 'btg',
              weightPerUnit: '22,6',
              unitPrice: '15.000',
            },
            { description: 'Ongkos kirim', qty: '1', unit: 'ls', unitPrice: '150.000' },
          ],
        },
      }),
      201,
    )
    await json(call(`/api/purchases/${po.id}/order`, { method: 'POST', cookie: owner }))
    const [angle, freight] = po.items
    const received = await json<{ purchase: { receipts: { id: string }[] } }>(
      call(`/api/purchases/${po.id}/receipts`, {
        method: 'POST',
        cookie: owner,
        body: {
          date: today,
          items: [
            { itemId: angle?.id, qty: '10', toStock: true },
            { itemId: freight?.id, qty: '1', toStock: false },
          ],
        },
      }),
      201,
    )
    const list = await json<StockList>(call('/api/stock', { cookie: owner }))
    const row = list.rows.find((r) => r.name === 'Siku 50 x 50 x 5')
    // 22,6 kg × 15.000 = 339.000 per batang, before PPN.
    expect(row).toMatchObject({ balance: '10.000', avgCost: '339000.00' })
    expect(list.rows.some((r) => r.name === 'Ongkos kirim')).toBe(false)

    const item = await json<StockItem>(call(`/api/stock/${row?.id}`, { cookie: owner }))
    expect(item.movements[0]).toMatchObject({
      kind: 'purchase',
      purchase: { number: expect.any(String) },
    })
    // PO stock is undone on the PO, not here.
    const direct = await call(`/api/stock/${row?.id}/movements/${item.movements[0]?.id}`, {
      method: 'DELETE',
      cookie: owner,
    })
    expect(direct.status).toBe(409)

    await json(move(row?.id ?? '', { kind: 'use', qty: '1', projectId }), 201)
    const undo = await call(
      `/api/purchases/${po.id}/receipts/${received.purchase.receipts[0]?.id}`,
      {
        method: 'DELETE',
        cookie: owner,
      },
    )
    expect(undo.status).toBe(409)
  })

  it('keeps leftover pieces and marks them used on a project', async () => {
    const offcut = await json<{ id: string }>(
      call('/api/stock/offcuts', {
        method: 'POST',
        cookie: field,
        body: {
          description: 'Pipa SUS 304 1,5"',
          size: '2,4 m',
          qty: 2,
          location: 'Rak B',
          sourceProjectId: projectId,
        },
      }),
      201,
    )
    const available = await json<Offcut[]>(call('/api/stock/offcuts', { cookie: owner }))
    expect(available.map((o) => o.id)).toContain(offcut.id)

    expect(
      (
        await call(`/api/stock/offcuts/${offcut.id}/status`, {
          method: 'POST',
          cookie: field,
          body: { action: 'use', projectId: otherProjectId, date: today },
        })
      ).status,
    ).toBe(204)
    const again = await call(`/api/stock/offcuts/${offcut.id}/status`, {
      method: 'POST',
      cookie: field,
      body: { action: 'scrap' },
    })
    expect(again.status).toBe(409)
    const stillAvailable = await json<Offcut[]>(call('/api/stock/offcuts', { cookie: owner }))
    expect(stillAvailable.map((o) => o.id)).not.toContain(offcut.id)
    const all = await json<Offcut[]>(call('/api/stock/offcuts?view=all', { cookie: owner }))
    expect(all.find((o) => o.id === offcut.id)).toMatchObject({
      status: 'used',
      usedProject: { id: otherProjectId },
    })
    const usage = await json<{ offcuts: { id: string }[] }>(
      call(`/api/stock/project/${otherProjectId}`, { cookie: owner }),
    )
    expect(usage.offcuts.map((o) => o.id)).toEqual([offcut.id])
  })

  it('lets estimators read only and keeps other tenants out', async () => {
    const list = await json<StockList>(call('/api/stock', { cookie: estimator }))
    expect(list.rows.length).toBeGreaterThan(0)
    const write = await call('/api/stock', {
      method: 'POST',
      cookie: estimator,
      body: { name: 'Elektroda', unit: 'dus' },
    })
    expect(write.status).toBe(403)
    const id = list.rows[0]?.id
    expect((await call(`/api/stock/${id}`, { cookie: stranger })).status).toBe(404)
    expect((await json<StockList>(call('/api/stock', { cookie: stranger }))).rows).toHaveLength(0)
    const dup = await call('/api/stock', {
      method: 'POST',
      cookie: owner,
      body: { name: 'plat BORDES 3 mm', unit: 'lbr' },
    })
    expect(dup.status).toBe(422)
  })
})
