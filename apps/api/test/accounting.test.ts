import { todayIn } from '@fabrikasi/core/numbering'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUpWithTenant } from './helpers'

type Line = { code: string; name: string; debit: string; credit: string }
type Entry = {
  date: string
  ref: string
  description: string
  source: string
  contact: string | null
  project: string | null
  lines: Line[]
}
type Journal = {
  entries: Entry[]
  accounts: { code: string; name: string; debit: string; credit: string }[]
  totals: { debit: string; credit: string }
  sales: { number: string; sellingPrice: string; tax: string; retention: string }[]
  receipts: { receiptNumber: string; amount: string; withholdingAmount: string }[]
  openingBalances: { code: string; name: string; amount: string }[]
  warnings: string[]
}
type Setup = {
  fixed: { key: string; code: string | null; defaultCode: string }[]
  cashAccounts: { id: string; name: string; code: string | null; defaultCode: string }[]
  categories: {
    id: string
    name: string
    direction: string
    code: string | null
    defaultCode: string | null
  }[]
}

const today = todayIn()
let owner = ''
let finance = ''
let viewer = ''
let field = ''
let invoiceNumber = ''
let pettyCash = ''
let bank = ''
let scaffolding = ''

const post = <T>(path: string, body: unknown, cookie = owner, status = 201) =>
  json<T>(call(path, { method: 'POST', cookie, body }), status)
const journal = (cookie = owner) =>
  json<Journal>(call(`/api/accounting/journal?from=${today}&to=${today}`, { cookie }))
const balanced = (e: Entry) =>
  e.lines.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0) === 0
const lines = (e: Entry | undefined) =>
  e?.lines.map(
    (l) => `${l.code} ${Number(l.debit) ? 'D' : 'K'} ${Number(l.debit) || Number(l.credit)}`,
  )

beforeAll(async () => {
  owner = await signUpWithTenant('acc-owner')
  finance = await addMember(owner, 'acc-finance', 'finance')
  viewer = await addMember(owner, 'acc-viewer', 'viewer')
  field = await addMember(owner, 'acc-field', 'field')
  const customer = await post<{ id: string }>('/api/customers', { name: 'PT Konveyor' })
  const project = await post<{ id: string; terms: { id: string }[] }>('/api/projects', {
    name: 'Conveyor frame',
    customerId: customer.id,
    contractValue: '20.000.000',
    taxMode: 'ppn',
    retentionPercent: '5',
    terms: [
      { label: 'DP', percent: '50' },
      { label: 'Pelunasan', percent: '50' },
    ],
  })
  const defaults = await json<{ values: Record<string, unknown> }>(
    call(`/api/invoices/defaults?term=${project.terms[0]?.id}`, { cookie: owner }),
  )
  const invoice = await post<{ id: string; number: string }>('/api/invoices', {
    ...defaults.values,
    issueDate: today,
  })
  await json(
    call(`/api/invoices/${invoice.id}/status`, {
      method: 'POST',
      cookie: owner,
      body: { action: 'send' },
    }),
  )
  invoiceNumber = invoice.number

  const accounts = await json<{ id: string; name: string }[]>(
    call('/api/cash/accounts', { cookie: owner }),
  )
  pettyCash = accounts[0]?.id ?? ''
  bank = (
    await post<{ id: string }>('/api/cash/accounts', {
      name: 'BCA operasional',
      kind: 'bank',
      openingBalance: '5.000.000',
    })
  ).id
  // 10,5 jt received, 200 rb PPh 23 withheld: settles the 10,7 jt due.
  await post(`/api/invoices/${invoice.id}/payments`, {
    date: today,
    accountId: bank,
    amount: '10.500.000',
    withholdingKind: 'pph23',
    withholdingRate: '2',
    withholdingBase: '10.000.000',
    withholdingAmount: '200.000',
  })

  const categories = await json<{ id: string; name: string; direction: string }[]>(
    call('/api/cash/categories', { cookie: owner }),
  )
  const material = categories.find((c) => c.direction === 'out' && c.name === 'Material')?.id
  scaffolding = (
    await post<{ id: string }>('/api/cash/categories', {
      direction: 'out',
      name: 'Sewa scaffolding',
    })
  ).id
  const spend = (categoryId: string | undefined, amount: string, description: string) =>
    post('/api/cash/transactions', {
      direction: 'out',
      accountId: pettyCash,
      date: today,
      amount,
      description,
      categoryId,
    })
  await spend(material, '2.000.000', 'Pipa hollow 40x40')
  await spend(scaffolding, '750.000', 'Sewa scaffolding 1 minggu')
  await post('/api/cash/transfers', {
    fromAccountId: bank,
    toAccountId: pettyCash,
    date: today,
    amount: '3.000.000',
    description: 'Isi kas kecil',
  })
})

afterAll(cleanup)

describe('accounting export', () => {
  it('books invoices, payments and the cash book as balanced journal entries', async () => {
    const j = await journal(viewer)
    expect(j.entries.every(balanced)).toBe(true)
    expect(j.totals.debit).toBe(j.totals.credit)

    const sale = j.entries.find((e) => e.source === 'invoice')
    expect(sale).toMatchObject({ ref: invoiceNumber, contact: 'PT Konveyor' })
    expect(sale?.project).toMatch(/Conveyor frame$/)
    // 10 jt + PPN 12% = 11,2 jt; 5% retention (500 rb) is held back from the 10,7 jt due.
    expect(lines(sale)).toEqual([
      '1-10100 D 10700000',
      '1-10102 D 500000',
      '4-40000 K 10000000',
      '2-20500 K 1200000',
    ])
    const payment = j.entries.find((e) => e.source === 'payment')
    expect(lines(payment)).toEqual(['1-10002 D 10500000', '1-10502 D 200000', '1-10100 K 10700000'])

    const cash = j.entries.filter((e) => e.source === 'cash')
    expect(cash.map(lines)).toEqual([
      ['5-50100 D 2000000', '1-10001 K 2000000'],
      ['6-69999 D 750000', '1-10001 K 750000'],
    ])
    expect(cash[0]?.ref).toMatch(new RegExp(`^KAS-${today.replaceAll('-', '')}-[0-9A-F]{8}$`))
    const transfer = j.entries.find((e) => e.source === 'transfer')
    expect(lines(transfer)).toEqual(['1-10001 D 3000000', '1-10002 K 3000000'])

    expect(j.warnings).toEqual([
      'Kategori "Sewa scaffolding" belum punya kode akun, jadi masuk ke Beban lain-lain (6-69999).',
    ])
    expect(j.sales[0]).toMatchObject({ sellingPrice: '10000000.00', tax: '1200000.00' })
    expect(j.receipts[0]).toMatchObject({ amount: '10500000.00', withholdingAmount: '200000.00' })
    expect(j.openingBalances).toEqual([
      { code: '1-10002', name: 'BCA operasional', amount: '5000000.00' },
    ])
    expect(j.accounts.find((a) => a.code === '1-10100')).toMatchObject({
      debit: '10700000.00',
      credit: '10700000.00',
    })
  })

  it("uses the company's own account codes once set", async () => {
    const setup = await json<Setup>(call('/api/accounting/accounts', { cookie: finance }))
    expect(setup.cashAccounts.map((a) => [a.name, a.defaultCode])).toEqual([
      ['Kas kecil', '1-10001'],
      ['BCA operasional', '1-10002'],
    ])
    expect(setup.categories.find((c) => c.id === scaffolding)?.defaultCode).toBeNull()

    const saved = await json<Setup>(
      call('/api/accounting/accounts', {
        method: 'PUT',
        cookie: finance,
        body: {
          fixed: { revenue: '4100', outputVat: '' },
          cashAccounts: [{ id: pettyCash, code: '1101' }],
          categories: [{ id: scaffolding, code: '5-50450' }],
        },
      }),
    )
    expect(saved.fixed.find((f) => f.key === 'revenue')?.code).toBe('4100')
    const j = await journal()
    expect(j.warnings).toEqual([])
    expect(lines(j.entries.find((e) => e.source === 'invoice'))).toContain('4100 K 10000000')
    expect(j.entries.filter((e) => e.source === 'cash').map(lines)[1]).toEqual([
      '5-50450 D 750000',
      '1101 K 750000',
    ])

    const bad = await call('/api/accounting/accounts', {
      method: 'PUT',
      cookie: finance,
      body: { fixed: { revenue: 'Pendapatan; DROP' } },
    })
    expect(bad.status).toBe(400)
  })

  it('is for finance, owners and the accountant', async () => {
    expect(
      (await call(`/api/accounting/journal?from=${today}&to=${today}`, { cookie: field })).status,
    ).toBe(403)
    const viewerEdit = await call('/api/accounting/accounts', {
      method: 'PUT',
      cookie: viewer,
      body: { fixed: { revenue: '4000' } },
    })
    expect(viewerEdit.status).toBe(403)
    const backwards = await call(`/api/accounting/journal?from=${today}&to=2020-01-01`, {
      cookie: owner,
    })
    expect(backwards.status).toBe(400)
  })
})

describe('accounting export: the sales sheet', () => {
  it('shows the price after discount and leaves retention invoices out of sales', async () => {
    const shop = await signUpWithTenant('acc-sales')
    const send = (id: string) =>
      json(
        call(`/api/invoices/${id}/status`, {
          method: 'POST',
          cookie: shop,
          body: { action: 'send' },
        }),
      )
    const customer = await post<{ id: string }>('/api/customers', { name: 'CV Diskon' }, shop)
    const discounted = await post<{ id: string; number: string }>(
      '/api/invoices',
      {
        kind: 'regular',
        customerId: customer.id,
        subject: 'Teralis',
        issueDate: today,
        dueDate: today,
        taxMode: 'ppn',
        items: [
          {
            description: 'Teralis',
            qty: '10',
            unit: 'm',
            unitPrice: '1.000.000',
            discount: '1.000.000',
          },
        ],
      },
      shop,
    )
    await send(discounted.id)

    const project = await post<{ id: string; terms: { id: string }[] }>(
      '/api/projects',
      {
        name: 'Mezzanine',
        customerId: customer.id,
        contractValue: '20.000.000',
        taxMode: 'ppn',
        retentionPercent: '5',
        terms: [{ label: 'Lunas', percent: '100' }],
      },
      shop,
    )
    const fromDefaults = async (query: string) => {
      const d = await json<{ values: Record<string, unknown> }>(
        call(`/api/invoices/defaults?${query}`, { cookie: shop }),
      )
      const invoice = await post<{ id: string; number: string }>('/api/invoices', d.values, shop)
      await send(invoice.id)
      return invoice
    }
    const termin = await fromDefaults(`term=${project.terms[0]?.id}`)
    const retention = await fromDefaults(`retention=${project.id}`)

    const j = await json<Journal>(
      call(`/api/accounting/journal?from=${today}&to=${today}`, { cookie: shop }),
    )
    expect(j.totals.debit).toBe(j.totals.credit)
    // 10 jt less 1 jt discount: 9 jt, not 8 jt.
    expect(j.sales.find((s) => s.number === discounted.number)?.sellingPrice).toBe('9000000.00')
    // The termin sells 20 jt; its 1 jt retention, billed again later, isn't a sale.
    const price = (number: string) => j.sales.find((s) => s.number === number)?.sellingPrice
    expect(price(termin.number)).toBe('20000000.00')
    expect(price(retention.number)).toBe('0.00')
  })
})
