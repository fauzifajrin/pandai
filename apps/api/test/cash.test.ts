import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, png, signUpWithTenant, upload } from './helpers'

type Account = { id: string; name: string; balance: string | null }
type Category = { id: string; direction: 'in' | 'out'; name: string }
type Book = {
  summary: { opening: string | null; closing: string | null; totalIn: string; totalOut: string }
  rows: { id: string; description: string; balance: string | null; createdByName: string }[]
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
    expect(book.summary).toEqual({
      opening: '0.00',
      totalIn: '5000000.00',
      totalOut: '250000.00',
      closing: '4750000.00',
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
})
