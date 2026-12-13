// Regression tests for document-flow guards: double billing, revisions, stock,
// leads, asset moves, PO receipts and PO payments edited in Kas.
import { todayIn } from '@fabrikasi/core/numbering'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUpWithTenant } from './helpers'

type Quote = {
  id: string
  status: string
  customerId: string
  link: { token: string } | null
  invoice: { id: string } | null
}
type StockItem = {
  id: string
  balance: string
  movements: { id: string; kind: string }[]
}
type Purchase = {
  id: string
  number: string
  items: { id: string; receivedQty: string }[]
  receipts: { id: string }[]
  payments: { id: string; amount: string }[]
  outstanding: string
}

let owner = ''
let customerA = ''
let customerB = ''
const today = todayIn()

const post = <T>(path: string, body?: unknown, status = 201) =>
  json<T>(call(path, { method: 'POST', cookie: owner, body }), status)
const get = <T>(path: string) => json<T>(call(path, { cookie: owner }))

const quoteBody = (customerId: string, unitPrice = '10.000.000') => ({
  customerId,
  subject: 'Pagar hollow',
  issueDate: today,
  validUntil: today,
  taxMode: 'none',
  items: [{ description: 'Pagar hollow', qty: '1', unit: 'ls', unitPrice }],
})

async function newProject(name: string) {
  return post<{ id: string; terms: { id: string }[] }>('/api/projects', {
    name,
    customerId: customerA,
    contractValue: '1.000.000',
    taxMode: 'none',
    terms: [],
  })
}

beforeAll(async () => {
  owner = await signUpWithTenant('flow-guards')
  customerA = (await post<{ id: string }>('/api/customers', { name: 'CV Alpha', address: 'Jl A' }))
    .id
  customerB = (await post<{ id: string }>('/api/customers', { name: 'PT Beta', address: 'Jl B' }))
    .id
})

afterAll(cleanup)

describe('document flow guards', () => {
  it('refuses a project from a quote that was already invoiced directly', async () => {
    const quote = await post<Quote>('/api/quotes', quoteBody(customerA))
    for (const action of ['send', 'accept']) {
      await json(
        call(`/api/quotes/${quote.id}/transition`, {
          method: 'POST',
          cookie: owner,
          body: { action },
        }),
      )
    }
    const defaults = await get<{ values: Record<string, unknown> }>(
      `/api/invoices/defaults?quote=${quote.id}`,
    )
    const invoice = await post<{ id: string; number: string }>('/api/invoices', defaults.values)

    const project = {
      quoteId: quote.id,
      name: 'Pagar',
      customerId: customerA,
      contractValue: '10.000.000',
      taxMode: 'none',
      terms: [{ label: 'Lunas', percent: '100' }],
    }
    const refused = await json<{ message: string }>(
      call('/api/projects', { method: 'POST', cookie: owner, body: project }),
      409,
    )
    expect(refused.message).toContain(invoice.number)

    // Once that invoice is cancelled, the quote can become a project after all.
    await json(
      call(`/api/invoices/${invoice.id}/status`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'cancel', reason: 'Jadi proyek' },
      }),
    )
    await post('/api/projects', project)
  })

  it('keeps the customer of a quote on its revisions, which share one link', async () => {
    const quote = await post<Quote>('/api/quotes', quoteBody(customerA))
    // A first draft can still go to another customer.
    await json(
      call(`/api/quotes/${quote.id}`, { method: 'PUT', cookie: owner, body: quoteBody(customerB) }),
    )
    await json(
      call(`/api/quotes/${quote.id}`, { method: 'PUT', cookie: owner, body: quoteBody(customerA) }),
    )
    const sent = await json<Quote>(
      call(`/api/quotes/${quote.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'send' },
      }),
    )
    const revision = await post<Quote>(`/api/quotes/${quote.id}/revise`)

    const refused = await json<{ message: string }>(
      call(`/api/quotes/${revision.id}`, {
        method: 'PUT',
        cookie: owner,
        body: quoteBody(customerB, '99.000.000'),
      }),
      422,
    )
    expect(refused.message).toContain('tidak bisa diganti')
    // Same customer, new price: fine.
    await json(
      call(`/api/quotes/${revision.id}`, {
        method: 'PUT',
        cookie: owner,
        body: quoteBody(customerA, '12.000.000'),
      }),
    )
    await json(
      call(`/api/quotes/${revision.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'send' },
      }),
    )
    const page = await json<{ quote: { customer: { name: string }; total: string } }>(
      call(`/api/public/quotes/${sent.link?.token}`),
    )
    expect(page.quote).toMatchObject({ customer: { name: 'CV Alpha' }, total: '12000000.00' })
  })

  it("won't delete a use that a later return of the same project depends on", async () => {
    const project = await newProject('Rak gudang')
    const item = await post<{ id: string }>('/api/stock', {
      name: 'Plat bordes 3mm',
      unit: 'lbr',
      openingQty: '10',
      openingCost: '100.000',
    })
    const move = (body: Record<string, unknown>) =>
      post(`/api/stock/${item.id}/movements`, { date: today, projectId: project.id, ...body })
    await move({ kind: 'use', qty: '10' })
    await move({ kind: 'return', qty: '4' })

    const detail = await get<StockItem>(`/api/stock/${item.id}`)
    const use = detail.movements.find((m) => m.kind === 'use')
    const refused = await json<{ message: string }>(
      call(`/api/stock/${item.id}/movements/${use?.id}`, { method: 'DELETE', cookie: owner }),
      409,
    )
    expect(refused.message).toContain('pengembaliannya')
    expect((await get<StockItem>(`/api/stock/${item.id}`)).balance).toBe('4.000')

    // Removing the return first, then the use, puts everything back.
    const ret = detail.movements.find((m) => m.kind === 'return')
    await json(
      call(`/api/stock/${item.id}/movements/${ret?.id}`, { method: 'DELETE', cookie: owner }),
    )
    await json(
      call(`/api/stock/${item.id}/movements/${use?.id}`, { method: 'DELETE', cookie: owner }),
    )
    expect((await get<StockItem>(`/api/stock/${item.id}`)).balance).toBe('10.000')
  })

  it('lets a lead get a new quote once its quote was cancelled', async () => {
    const lead = await post<{ id: string }>('/api/leads', {
      name: 'Budi',
      phone: '081234567890',
      jobType: 'Kanopi',
      source: 'whatsapp',
    })
    const withCustomer = await post<{ customerId: string }>(
      `/api/leads/${lead.id}/customer`,
      undefined,
      200,
    )
    const first = await post<Quote>(
      `/api/quotes?lead=${lead.id}`,
      quoteBody(withCustomer.customerId),
    )

    // While that quote is live, a second one is refused.
    await json(
      call(`/api/quotes?lead=${lead.id}`, {
        method: 'POST',
        cookie: owner,
        body: quoteBody(withCustomer.customerId),
      }),
      409,
    )
    await json(
      call(`/api/quotes/${first.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'cancel' },
      }),
    )
    const second = await post<Quote>(
      `/api/quotes?lead=${lead.id}`,
      quoteBody(withCustomer.customerId),
    )
    const after = await get<{ stage: string; quote: { id: string; status: string } }>(
      `/api/leads/${lead.id}`,
    )
    expect(after).toMatchObject({ stage: 'quoted', quote: { id: second.id, status: 'draft' } })
  })

  it('puts an asset back where it was when its first move is undone', async () => {
    const asset = await post<{ id: string }>('/api/assets', {
      name: 'Trafo las 400A',
      category: 'welding',
      location: 'Gudang A',
    })
    const moved = await post<{ location: string; moves: { id: string }[] }>(
      `/api/assets/${asset.id}/moves`,
      { date: today, location: 'Gudang B' },
    )
    expect(moved.location).toBe('Gudang B')
    await json(
      call(`/api/assets/${asset.id}/moves/${moved.moves[0]?.id}`, {
        method: 'DELETE',
        cookie: owner,
      }),
    )
    const undone = await get<{ location: string; project: { id: string } | null }>(
      `/api/assets/${asset.id}`,
    )
    expect(undone).toMatchObject({ location: 'Gudang A', project: null })

    // Out to a project, back to another place, undo: it is out at the project again,
    // and its own place is the one it had before.
    const project = await newProject('Kanopi gudang')
    await post(`/api/assets/${asset.id}/moves`, { date: today, projectId: project.id })
    const back = await post<{ moves: { id: string }[] }>(`/api/assets/${asset.id}/moves`, {
      date: today,
      location: 'Gudang C',
    })
    await json(
      call(`/api/assets/${asset.id}/moves/${back.moves[0]?.id}`, {
        method: 'DELETE',
        cookie: owner,
      }),
    )
    expect(await get(`/api/assets/${asset.id}`)).toMatchObject({
      location: 'Gudang A',
      project: { id: project.id },
    })
  })
})

describe('warehouse POs', () => {
  let vendorId = ''
  let account = ''
  let material = ''

  beforeAll(async () => {
    vendorId = (await post<{ id: string }>('/api/vendors', { name: 'Toko Besi Audit' })).id
    const accounts = await get<{ id: string }[]>('/api/cash/accounts')
    account = accounts[0]?.id ?? ''
    const categories =
      await get<{ id: string; name: string; direction: string }[]>('/api/cash/categories')
    material = categories.find((c) => c.direction === 'out' && c.name === 'Material')?.id ?? ''
  })

  async function orderedPo(items: { description: string; qty: string; unitPrice: string }[]) {
    const po = await post<Purchase>('/api/purchases', {
      vendorId,
      projectId: null,
      issueDate: today,
      expectedDate: '',
      taxRate: '0',
      terms: '',
      items: items.map((i) => ({ ...i, basis: 'unit', unit: 'btg' })),
    })
    return json<Purchase>(call(`/api/purchases/${po.id}/order`, { method: 'POST', cookie: owner }))
  }

  it('counts a PO line listed twice in one delivery as their sum', async () => {
    const po = await orderedPo([{ description: 'Hollow 40x40', qty: '10', unitPrice: '80.000' }])
    const itemId = po.items[0]?.id
    const refused = await json<{ message: string }>(
      call(`/api/purchases/${po.id}/receipts`, {
        method: 'POST',
        cookie: owner,
        body: {
          date: today,
          items: [
            { itemId, qty: '6' },
            { itemId, qty: '6' },
          ],
        },
      }),
      422,
    )
    expect(refused.message).toContain('sisa yang belum diterima')
    const received = await post<{ purchase: Purchase }>(`/api/purchases/${po.id}/receipts`, {
      date: today,
      items: [
        { itemId, qty: '4' },
        { itemId, qty: '6' },
      ],
    })
    expect(received.purchase.items[0]?.receivedQty).toBe('10.000')
  })

  it("won't undo a delivery whose lines on one stock item were partly used", async () => {
    const po = await orderedPo([
      { description: 'Besi siku 40', qty: '10', unitPrice: '100.000' },
      { description: 'besi siku 40', qty: '10', unitPrice: '110.000' },
    ])
    const received = await post<{ purchase: Purchase; receiptId: string }>(
      `/api/purchases/${po.id}/receipts`,
      { date: today, items: po.items.map((i) => ({ itemId: i.id, qty: '10', toStock: true })) },
    )
    const stock = await get<{ rows: { id: string; name: string; balance: string }[] }>('/api/stock')
    const item = stock.rows.find((r) => r.name.toLowerCase() === 'besi siku 40')
    expect(item?.balance).toBe('20.000')
    const project = await newProject('Tangga besi')
    await post(`/api/stock/${item?.id}/movements`, {
      kind: 'use',
      date: today,
      qty: '5',
      projectId: project.id,
    })

    await json(
      call(`/api/purchases/${po.id}/receipts/${received.receiptId}`, {
        method: 'DELETE',
        cookie: owner,
      }),
      409,
    )
    expect((await get<StockItem>(`/api/stock/${item?.id}`)).balance).toBe('15.000')
  })

  it('keeps a PO payment edited in Kas a payment of that PO', async () => {
    const po = await orderedPo([{ description: 'Pipa 2 inch', qty: '10', unitPrice: '100.000' }])
    const paid = await post<Purchase>(`/api/purchases/${po.id}/payments`, {
      accountId: account,
      categoryId: material,
      date: today,
      amount: '400.000',
    })
    const paymentId = paid.payments[0]?.id
    const edit = (body: Record<string, unknown>) =>
      call(`/api/cash/transactions/${paymentId}`, {
        method: 'PUT',
        cookie: owner,
        body: {
          direction: 'out',
          accountId: account,
          date: today,
          amount: '400.000',
          description: `Pembayaran ${po.number}`,
          categoryId: material,
          projectId: null,
          vendorId,
          receiptFileId: null,
          ...body,
        },
      })

    const over = await json<{ message: string }>(edit({ amount: '1.000.001' }), 422)
    expect(over.message).toContain('Melebihi sisa tagihan')
    await json(edit({ direction: 'in' }), 422)
    await json(edit({ vendorId: null }), 422)

    await json(edit({ amount: '1.000.000' }))
    const after = await get<Purchase>(`/api/purchases/${po.id}`)
    expect(after).toMatchObject({ outstanding: '0.00', payments: [{ amount: '1000000.00' }] })

    // Deleting it in Kas stays the way to undo a payment.
    await json(call(`/api/cash/transactions/${paymentId}`, { method: 'DELETE', cookie: owner }))
    expect((await get<Purchase>(`/api/purchases/${po.id}`)).outstanding).toBe('1000000.00')
  })
})
