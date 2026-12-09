import { todayIn } from '@fabrikasi/core/numbering'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, pdf, signUpWithTenant } from './helpers'

type Item = {
  id: string
  description: string
  basis: string
  qty: string
  receivedQty: string
  amount: string
}
type Purchase = {
  id: string
  number: string
  status: string
  subtotal: string
  tax: string
  total: string
  paid: string
  outstanding: string
  vendorSnapshot: { name: string }
  items: Item[]
  receipts: { id: string; lines: { itemId: string; qty: string }[] }[]
  payments: { id: string; amount: string }[]
}
type PurchaseList = {
  rows: { id: string; number: string; status: string; paid: string; receivedQty: string }[]
  payable: string
}

let owner = ''
let finance = ''
let estimator = ''
let field = ''
let stranger = ''
let vendorId = ''
let projectId = ''
let account = ''
let material = ''
const today = todayIn()

const po = (extra: Record<string, unknown> = {}) => ({
  vendorId,
  projectId,
  issueDate: today,
  expectedDate: '',
  taxRate: '11',
  terms: 'Kirim ke workshop\nSertakan surat jalan',
  items: [
    {
      description: 'Pipa SUS 304 1,5" x 1,2 mm',
      basis: 'kg',
      qty: '10',
      unit: 'btg',
      weightPerUnit: '7,5',
      unitPrice: '52.000',
    },
    { description: 'Ongkos kirim', basis: 'unit', qty: '1', unit: 'ls', unitPrice: '250.000' },
  ],
  ...extra,
})

beforeAll(async () => {
  owner = await signUpWithTenant('po-owner')
  finance = await addMember(owner, 'po-finance', 'finance')
  estimator = await addMember(owner, 'po-estimator', 'estimator')
  field = await addMember(owner, 'po-field', 'field')
  stranger = await signUpWithTenant('po-stranger')
  vendorId = (
    await json<{ id: string }>(
      call('/api/vendors', {
        method: 'POST',
        cookie: owner,
        body: {
          name: 'Toko Besi Sinar',
          address: 'Jl. Industri 4, Cikarang',
          contactName: 'Koh Ahong',
        },
      }),
      201,
    )
  ).id
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Air Bersih' } }),
    201,
  )
  projectId = (
    await json<{ id: string }>(
      call('/api/projects', {
        method: 'POST',
        cookie: owner,
        body: {
          name: 'Railing WWTP',
          customerId: customer.id,
          contractValue: '80.000.000',
          taxMode: 'none',
          terms: [{ label: 'Pelunasan', percent: '100' }],
        },
      }),
      201,
    )
  ).id
  const accounts = await json<{ id: string }[]>(call('/api/cash/accounts', { cookie: owner }))
  account = accounts[0]?.id ?? ''
  const categories = await json<{ id: string; name: string; direction: string }[]>(
    call('/api/cash/categories', { cookie: owner }),
  )
  material = categories.find((c) => c.direction === 'out' && c.name === 'Material')?.id ?? ''
})

afterAll(cleanup)

describe('purchase orders API', () => {
  it('prices lines per kg or per piece, adds PPN and numbers the PO', async () => {
    const created = await json<Purchase>(
      call('/api/purchases', { method: 'POST', cookie: finance, body: po() }),
      201,
    )
    // 10 btg × 7,5 kg × 52.000 = 3.900.000; + 250.000 = 4.150.000; PPN 11% = 456.500
    expect(created).toMatchObject({
      status: 'draft',
      subtotal: '4150000.00',
      tax: '456500.00',
      total: '4606500.00',
      outstanding: '0.00',
      vendorSnapshot: { name: 'Toko Besi Sinar' },
    })
    expect(created.number).toMatch(/^PO\/\d{4}\/\d{2}\/0001$/)
    expect(created.items.map((i) => i.amount)).toEqual(['3900000.00', '250000.00'])

    const pdfFile = await pdf(call(`/api/purchases/${created.id}/pdf`, { cookie: estimator }))
    expect(pdfFile.name).toBe(`PO ${created.number.replaceAll('/', '-')}.pdf`)
  })

  it('needs a weight for a per-kg line and refuses an inactive vendor', async () => {
    const noWeight = await call('/api/purchases', {
      method: 'POST',
      cookie: owner,
      body: po({
        items: [{ description: 'Plat', basis: 'kg', qty: '2', unit: 'lbr', unitPrice: '1' }],
      }),
    })
    expect(noWeight.status).toBe(400)

    const old = await json<{ id: string }>(
      call('/api/vendors', {
        method: 'POST',
        cookie: owner,
        body: { name: 'Vendor lama', active: false },
      }),
      201,
    )
    const inactive = await call('/api/purchases', {
      method: 'POST',
      cookie: owner,
      body: po({ vendorId: old.id }),
    })
    expect(inactive.status).toBe(422)
  })

  it('lets finance order, receive in parts and pay, and tracks what is owed', async () => {
    const draft = await json<Purchase>(
      call('/api/purchases', { method: 'POST', cookie: finance, body: po({ taxRate: '0' }) }),
      201,
    )
    const [pipe, freight] = draft.items
    if (!pipe || !freight) throw new Error('items missing')

    // A draft can't be received or paid yet.
    const early = await call(`/api/purchases/${draft.id}/receipts`, {
      method: 'POST',
      cookie: finance,
      body: { date: today, items: [{ itemId: pipe.id, qty: '4' }] },
    })
    expect(early.status).toBe(409)

    const ordered = await json<Purchase>(
      call(`/api/purchases/${draft.id}/order`, { method: 'POST', cookie: finance }),
    )
    expect(ordered).toMatchObject({ status: 'ordered', outstanding: '4150000.00' })
    // Ordered POs are no longer edited.
    const edit = await call(`/api/purchases/${draft.id}`, {
      method: 'PUT',
      cookie: finance,
      body: po(),
    })
    expect(edit.status).toBe(409)

    const part = await json<{ purchase: Purchase }>(
      call(`/api/purchases/${draft.id}/receipts`, {
        method: 'POST',
        cookie: finance,
        body: { date: today, reference: 'SJ-118', items: [{ itemId: pipe.id, qty: '4' }] },
      }),
      201,
    )
    expect(part.purchase.status).toBe('partial')
    expect(part.purchase.items[0]?.receivedQty).toBe('4.000')

    const tooMany = await call(`/api/purchases/${draft.id}/receipts`, {
      method: 'POST',
      cookie: finance,
      body: { date: today, items: [{ itemId: pipe.id, qty: '7' }] },
    })
    expect(tooMany.status).toBe(422)

    const full = await json<{ purchase: Purchase }>(
      call(`/api/purchases/${draft.id}/receipts`, {
        method: 'POST',
        cookie: finance,
        body: {
          date: today,
          items: [
            { itemId: pipe.id, qty: '6' },
            { itemId: freight.id, qty: '1' },
          ],
        },
      }),
      201,
    )
    expect(full.purchase.status).toBe('received')

    // Undoing the last delivery puts the PO back to partial.
    const undone = await json<Purchase>(
      call(`/api/purchases/${draft.id}/receipts/${full.purchase.receipts[0]?.id}`, {
        method: 'DELETE',
        cookie: finance,
      }),
    )
    expect(undone.status).toBe('partial')
    expect(undone.receipts).toHaveLength(1)

    const paid = await json<Purchase>(
      call(`/api/purchases/${draft.id}/payments`, {
        method: 'POST',
        cookie: finance,
        body: { accountId: account, categoryId: material, date: today, amount: '1.000.000' },
      }),
      201,
    )
    expect(paid).toMatchObject({ paid: '1000000.00', outstanding: '3150000.00' })

    const over = await call(`/api/purchases/${draft.id}/payments`, {
      method: 'POST',
      cookie: finance,
      body: { accountId: account, categoryId: material, date: today, amount: '3.150.001' },
    })
    expect(over.status).toBe(422)

    // The payment is a Kas expense on the project, from the vendor.
    const txs = await json<{
      rows: {
        description: string
        vendorId: string | null
        project: { id: string } | null
        costType: string | null
      }[]
    }>(call(`/api/cash/transactions?vendor=${vendorId}`, { cookie: owner }))
    const row = txs.rows.find((r) => r.description.startsWith(`Pembayaran ${draft.number}`))
    expect(row).toMatchObject({ vendorId, project: { id: projectId }, costType: 'material' })

    const payable = await json<PurchaseList>(call('/api/purchases?view=payable', { cookie: owner }))
    expect(payable.rows.map((r) => r.id)).toContain(draft.id)
    expect(payable.rows.find((r) => r.id === draft.id)?.paid).toBe('1000000.00')

    const vendors = await json<{ id: string; payable: string }[]>(
      call('/api/vendors', { cookie: owner }),
    )
    expect(vendors.find((v) => v.id === vendorId)?.payable).toBe('3150000.00')

    // Something arrived, so it can't be cancelled; the vendor can't be deleted either.
    const cancel = await call(`/api/purchases/${draft.id}/cancel`, {
      method: 'POST',
      cookie: finance,
      body: { reason: 'batal' },
    })
    expect(cancel.status).toBe(409)
    const removeVendor = await call(`/api/vendors/${vendorId}`, { method: 'DELETE', cookie: owner })
    expect(removeVendor.status).toBe(409)
  })

  it('cancels an ordered PO with nothing received, and deletes only drafts', async () => {
    const draft = await json<Purchase>(
      call('/api/purchases', { method: 'POST', cookie: owner, body: po() }),
      201,
    )
    await json(call(`/api/purchases/${draft.id}/order`, { method: 'POST', cookie: owner }))
    const remove = await call(`/api/purchases/${draft.id}`, { method: 'DELETE', cookie: owner })
    expect(remove.status).toBe(409)
    const cancelled = await json<Purchase>(
      call(`/api/purchases/${draft.id}/cancel`, {
        method: 'POST',
        cookie: owner,
        body: { reason: 'Harga naik' },
      }),
    )
    expect(cancelled).toMatchObject({ status: 'cancelled', outstanding: '0.00' })

    const other = await json<Purchase>(
      call('/api/purchases', { method: 'POST', cookie: owner, body: po() }),
      201,
    )
    expect(
      (await call(`/api/purchases/${other.id}`, { method: 'DELETE', cookie: owner })).status,
    ).toBe(204)
    expect((await call(`/api/purchases/${other.id}`, { cookie: owner })).status).toBe(404)
  })

  it('lets estimators read, keeps field staff and other tenants out', async () => {
    const list = await json<PurchaseList>(call('/api/purchases?view=all', { cookie: estimator }))
    expect(list.rows.length).toBeGreaterThan(0)
    const write = await call('/api/purchases', { method: 'POST', cookie: estimator, body: po() })
    expect(write.status).toBe(403)
    expect((await call('/api/purchases', { cookie: field })).status).toBe(403)

    const id = list.rows[0]?.id
    expect((await call(`/api/purchases/${id}`, { cookie: stranger })).status).toBe(404)
    const theirs = await json<PurchaseList>(call('/api/purchases?view=all', { cookie: stranger }))
    expect(theirs.rows).toHaveLength(0)
  })
})
