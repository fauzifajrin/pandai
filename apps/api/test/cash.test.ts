import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, png, signUpWithTenant, upload } from './helpers'

type Account = { id: string; name: string; balance: string | null }
type Category = { id: string; direction: 'in' | 'out'; name: string }
type Book = {
  summary: {
    opening: string | null
    closing: string | null
    totalIn: string
    totalOut: string
    previous: { key: string; from: string; to: string; totalIn: string; totalOut: string } | null
  }
  rows: {
    id: string
    description: string
    balance: string | null
    createdByName: string
    internal: boolean
  }[]
}

let owner = ''
let field = ''
let viewer = ''
let estimator = ''
let projectId = ''
let pettyCash = ''
let material = ''
let otherIn = ''

const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })
  .format(new Date())
  .slice(0, 7)
const today = `${month}-01`
const shift = (m: string, by: number) => {
  const [y, mm] = m.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, mm - 1 + by, 1)).toISOString().slice(0, 7)
}
const lastDay = (m: string) => {
  const [y, mm] = m.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10)
}

const cost = (overrides: Record<string, unknown> = {}) => ({
  direction: 'out',
  accountId: pettyCash,
  date: today,
  amount: '250.000',
  description: 'Kawat las 2,6mm',
  categoryId: material,
  projectId,
  costType: 'material',
  ...overrides,
})

beforeAll(async () => {
  owner = await signUpWithTenant('cash-owner')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Kas' } }),
    201,
  )
  projectId = (
    await json<{ id: string }>(
      call('/api/projects', {
        method: 'POST',
        cookie: owner,
        body: {
          name: 'Pagar BRC',
          customerId: customer.id,
          contractValue: '30.000.000',
          taxMode: 'none',
          terms: [{ label: 'Pelunasan', percent: '100' }],
        },
      }),
      201,
    )
  ).id
  field = await addMember(owner, 'cash-field', 'field')
  viewer = await addMember(owner, 'cash-viewer', 'viewer')
  estimator = await addMember(owner, 'cash-estimator', 'estimator')

  const accounts = await json<Account[]>(call('/api/cash/accounts', { cookie: owner }))
  pettyCash = accounts[0]?.id ?? ''
  const categories = await json<Category[]>(call('/api/cash/categories', { cookie: owner }))
  material = categories.find((c) => c.direction === 'out' && c.name === 'Material')?.id ?? ''
  otherIn = categories.find((c) => c.direction === 'in' && c.name === 'Lain-lain')?.id ?? ''
})

afterAll(cleanup)

describe('cash book API', () => {
  it('records money with a receipt and keeps the balance', async () => {
    const receipt = await json<{ id: string }>(
      upload(owner, { bytes: png, name: 'nota.png' }, 'receipt'),
      201,
    )
    await json(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: cost({
          direction: 'in',
          amount: '5.000.000',
          description: 'Setor kas',
          categoryId: otherIn,
          projectId: '',
          costType: null,
        }),
      }),
      201,
    )
    const created = await json<{ receiptFile: { id: string } | null; costType: string }>(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: cost({ receiptFileId: receipt.id }),
      }),
      201,
    )
    expect(created).toMatchObject({ receiptFile: { id: receipt.id }, costType: 'material' })

    const book = await json<Book>(
      call(`/api/cash/transactions?account=${pettyCash}&month=${month}`, { cookie: owner }),
    )
    expect(book.summary).toMatchObject({
      opening: '0.00',
      totalIn: '5000000.00',
      totalOut: '250000.00',
      closing: '4750000.00',
      previous: { key: shift(month, -1), totalIn: '0.00', totalOut: '0.00' },
    })
    expect(book.rows.map((r) => r.balance)).toEqual(['4750000.00', '5000000.00'])

    const costs = await json(call(`/api/projects/${projectId}/cash`, { cookie: owner }))
    expect(costs).toMatchObject({ totalCost: '250000.00', costs: { material: '250000.00' } })
  })

  it('lets field staff record project costs only, and see only their own', async () => {
    const accounts = await json<Account[]>(call('/api/cash/accounts', { cookie: field }))
    expect(accounts[0]).toMatchObject({ name: 'Kas kecil', balance: null })
    expect((await upload(field, { bytes: png, name: 'nota.png' }, 'receipt')).status).toBe(201)

    const mine = await json<{ id: string }>(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: field,
        body: cost({ description: 'Gerinda potong', amount: '45.000' }),
      }),
      201,
    )
    const withoutProject = await call('/api/cash/transactions', {
      method: 'POST',
      cookie: field,
      body: cost({ projectId: null, costType: null }),
    })
    expect(withoutProject.status).toBe(403)
    expect(await withoutProject.json()).toMatchObject({
      message: 'Peranmu hanya bisa mencatat biaya proyek',
    })

    const book = await json<Book>(call(`/api/cash/transactions?month=${month}`, { cookie: field }))
    expect(book.rows.map((r) => r.description)).toEqual(['Gerinda potong'])
    expect(book.summary.opening).toBeNull()

    // Their own fresh entry can be fixed; someone else's can't.
    await json(
      call(`/api/cash/transactions/${mine.id}`, {
        method: 'PUT',
        cookie: field,
        body: cost({ description: 'Gerinda potong 4 inch', amount: '45.000' }),
      }),
    )
    const ownerBook = await json<Book>(
      call(`/api/cash/transactions?account=${pettyCash}&month=${month}`, { cookie: owner }),
    )
    const ownersRow = ownerBook.rows.find((r) => r.description === 'Kawat las 2,6mm')
    const other = await call(`/api/cash/transactions/${ownersRow?.id}`, {
      method: 'PUT',
      cookie: field,
      body: cost(),
    })
    expect(other.status).toBe(403)
    expect((await call(`/api/cash/transactions/${ownersRow?.id}`, { cookie: field })).status).toBe(
      403,
    )
    await json(call(`/api/cash/transactions/${mine.id}`, { method: 'DELETE', cookie: field }))

    const refused = await Promise.all([
      call('/api/cash/imports', { cookie: field }),
      call(`/api/projects/${projectId}/cash`, { cookie: field }),
      call('/api/cash/transfers', {
        method: 'POST',
        cookie: field,
        body: { fromAccountId: pettyCash, toAccountId: pettyCash, date: today, amount: '1' },
      }),
    ])
    expect(refused.map((r) => r.status)).toEqual([403, 403, 403])
  })

  it('lets a viewer read the books but not write, and keeps estimators out', async () => {
    const book = await json<Book>(
      call(`/api/cash/transactions?account=${pettyCash}&month=${month}`, { cookie: viewer }),
    )
    expect(book.summary.closing).toBe('4750000.00')
    const write = await call('/api/cash/transactions', {
      method: 'POST',
      cookie: viewer,
      body: cost(),
    })
    expect(write.status).toBe(403)
    expect((await call('/api/cash/accounts', { cookie: estimator })).status).toBe(403)
  })

  it('transfers between accounts and imports a sheet that can be undone', async () => {
    const bank = await json<{ id: string }>(
      call('/api/cash/accounts', {
        method: 'POST',
        cookie: owner,
        body: { name: 'Mandiri', kind: 'bank', openingBalance: '0' },
      }),
      201,
    )
    await json(
      call('/api/cash/transfers', {
        method: 'POST',
        cookie: owner,
        body: { fromAccountId: pettyCash, toAccountId: bank.id, date: today, amount: '1.000.000' },
      }),
      201,
    )
    const accounts = await json<Account[]>(call('/api/cash/accounts', { cookie: owner }))
    expect(accounts.map((a) => [a.name, a.balance])).toEqual([
      ['Kas kecil', '3750000.00'],
      ['Mandiri', '1000000.00'],
    ])

    const imported = await json<{ id: string; rowCount: number }>(
      call('/api/cash/imports', {
        method: 'POST',
        cookie: owner,
        body: {
          accountId: bank.id,
          fileName: 'mutasi.xlsx',
          rows: [
            { date: '2026-01-05', direction: 'in', amount: '12500000', description: 'Pelunasan' },
            { date: '2026-01-06', direction: 'out', amount: '6500', description: 'Biaya admin' },
          ],
        },
      }),
      201,
    )
    expect(imported.rowCount).toBe(2)
    const undo = await json<{ rowCount: number }>(
      call(`/api/cash/imports/${imported.id}`, { method: 'DELETE', cookie: owner }),
    )
    expect(undo.rowCount).toBe(2)
  })

  it('sets a month against the same days of the month before', async () => {
    const before = shift(month, -1)
    const todayDay = Number(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()).slice(8),
    )
    const sameDay = `${before}-${String(Math.min(todayDay, Number(lastDay(before).slice(8)))).padStart(2, '0')}`
    const bca = await json<{ id: string }>(
      call('/api/cash/accounts', {
        method: 'POST',
        cookie: owner,
        body: { name: 'BCA', kind: 'bank', openingBalance: '0' },
      }),
      201,
    )
    await json(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: cost({
          accountId: bca.id,
          date: `${before}-01`,
          amount: '100.000',
          description: 'Sewa genset',
          projectId: '',
          costType: null,
        }),
      }),
      201,
    )
    await json(
      call('/api/cash/transfers', {
        method: 'POST',
        cookie: owner,
        body: {
          fromAccountId: bca.id,
          toAccountId: pettyCash,
          date: `${before}-01`,
          amount: '50.000',
        },
      }),
      201,
    )

    // All accounts: the running month against last month up to today's day, transfers left out.
    const all = await json<Book>(call(`/api/cash/transactions?month=${month}`, { cookie: owner }))
    expect(all.summary.previous).toEqual({
      key: before,
      from: `${before}-01`,
      to: sameDay,
      totalIn: '0.00',
      totalOut: '100000.00',
    })
    // One account counts the transfer out of it.
    const one = await json<Book>(
      call(`/api/cash/transactions?account=${bca.id}&month=${month}`, { cookie: owner }),
    )
    expect(one.summary.previous).toMatchObject({ totalIn: '0.00', totalOut: '150000.00' })
    // A past month is set against the whole month before it.
    const past = await json<Book>(call(`/api/cash/transactions?month=${before}`, { cookie: owner }))
    expect(past.summary).toMatchObject({
      totalOut: '100000.00',
      previous: { key: shift(month, -2), to: lastDay(shift(month, -2)) },
    })
    // A year holds both months; an unknown period is refused.
    const year = await json<Book & { period: { kind: string; key: string } }>(
      call(`/api/cash/transactions?account=${bca.id}&period=${before.slice(0, 4)}`, {
        cookie: owner,
      }),
    )
    expect(year.period).toMatchObject({ kind: 'year', key: before.slice(0, 4) })
    expect(year.rows.length).toBe(2)
    expect((await call('/api/cash/transactions?period=2026-Q5', { cookie: owner })).status).toBe(
      400,
    )
    // Without a month (a project's whole history) there is nothing to compare.
    const project = await json<Book>(
      call(`/api/cash/transactions?project=${projectId}`, { cookie: owner }),
    )
    expect(project.summary.previous).toBeNull()
  })

  it('leaves an archived account out of all accounts, but not out of a project', async () => {
    type Trend = { cash: { months: { month: string; in: string; out: string }[] } }
    const thisMonth = async () =>
      (await json<Trend>(call('/api/dashboard/trend', { cookie: owner }))).cash.months.find(
        (m) => m.month === month,
      )
    const bookOf = (query: string) =>
      json<Book>(call(`/api/cash/transactions?${query}`, { cookie: owner }))
    const before = await bookOf(`month=${month}`)
    const trendBefore = await thisMonth()

    const old = await json<{ id: string }>(
      call('/api/cash/accounts', {
        method: 'POST',
        cookie: owner,
        body: { name: 'Kas lama', kind: 'cash', openingBalance: '2.000.000' },
      }),
      201,
    )
    await json(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: {
          direction: 'in',
          accountId: old.id,
          date: `${shift(month, -1)}-01`,
          amount: '1.000.000',
          description: 'Uang masuk lama',
          categoryId: otherIn,
          projectId: '',
          costType: null,
        },
      }),
      201,
    )
    await json(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: cost({ accountId: old.id, amount: '200.000', description: 'Cat dari kas lama' }),
      }),
      201,
    )
    await json(
      call('/api/cash/transfers', {
        method: 'POST',
        cookie: owner,
        body: { fromAccountId: old.id, toAccountId: pettyCash, date: today, amount: '300.000' },
      }),
      201,
    )
    await json(
      call(`/api/cash/accounts/${old.id}`, {
        method: 'PUT',
        cookie: owner,
        body: { name: 'Kas lama', kind: 'cash', openingBalance: '2.000.000', archived: true },
      }),
    )

    // All accounts: the archived one's balance and entries are gone; what it
    // handed over to an open account is money in.
    const all = await bookOf(`month=${month}`)
    const plus = (a: string | null, b: number) => (Number(a) + b).toFixed(2)
    expect(all.summary).toMatchObject({
      opening: before.summary.opening,
      totalIn: plus(before.summary.totalIn, 300_000),
      totalOut: before.summary.totalOut,
      closing: plus(before.summary.closing, 300_000),
    })
    expect(all.rows.some((r) => r.description === 'Cat dari kas lama')).toBe(false)
    const handedOver = all.rows.filter((r) => r.description.includes('Kas lama'))
    expect(handedOver.map((r) => r.internal)).toEqual([false])
    // Transfers between open accounts still only move money around.
    expect(all.rows.filter((r) => r.internal).length).toBeGreaterThan(0)
    // The month after sets itself against the same figures.
    const next = await bookOf(`month=${shift(month, 1)}`)
    expect(next.summary.previous).toMatchObject({
      totalIn: all.summary.totalIn,
      totalOut: all.summary.totalOut,
    })
    // So does the dashboard.
    const trendAfter = await thisMonth()
    expect(trendAfter?.in).toBe(plus(trendBefore?.in ?? '0', 300_000))
    expect(trendAfter?.out).toBe(trendBefore?.out)

    // The archived account on its own still has its whole book.
    const alone = await bookOf(`account=${old.id}&month=${month}`)
    expect(alone.summary).toMatchObject({
      opening: '3000000.00',
      totalOut: '500000.00',
      closing: '2500000.00',
    })
    // A project's costs are its own, whatever account paid them.
    const project = await bookOf(`project=${projectId}`)
    expect(project.rows.some((r) => r.description === 'Cat dari kas lama')).toBe(true)
  })
})
