import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUpWithTenant } from './helpers'

type Customer = {
  id: string
  name: string
  contactName: string | null
  npwp: string | null
  pkp: boolean
  uses: number
}
type Vendor = {
  id: string
  name: string
  active: boolean
  payments: number
  totalPaid: string
  lastPaidOn: string | null
}
type Rate = {
  id: string
  code: string | null
  section: string
  name: string
  basis: string
  unit: string
  price: string
  active: boolean
}
type Book = { rows: { id: string; vendor: { id: string; name: string } | null }[] }

let owner = ''
let finance = ''
let estimator = ''
let field = ''
let stranger = ''
let accountId = ''
let outCategoryId = ''
let inCategoryId = ''

beforeAll(async () => {
  owner = await signUpWithTenant('master-owner')
  finance = await addMember(owner, 'master-finance', 'finance')
  estimator = await addMember(owner, 'master-estimator', 'estimator')
  field = await addMember(owner, 'master-field', 'field')
  stranger = await signUpWithTenant('master-stranger')
  const accounts = await json<{ id: string }[]>(call('/api/cash/accounts', { cookie: owner }))
  accountId = accounts[0]?.id ?? ''
  const categories = await json<{ id: string; direction: string }[]>(
    call('/api/cash/categories', { cookie: owner }),
  )
  outCategoryId = categories.find((c) => c.direction === 'out')?.id ?? ''
  inCategoryId = categories.find((c) => c.direction === 'in')?.id ?? ''
})

afterAll(cleanup)

const expense = (vendorId: string | null, amount = '1.500.000') => ({
  direction: 'out',
  accountId,
  date: '2026-12-08',
  amount,
  description: 'Plat 6 mm',
  categoryId: outCategoryId,
  vendorId,
})

describe('customers', () => {
  it('needs an NPWP for a PKP customer', async () => {
    const res = await call('/api/customers', {
      method: 'POST',
      cookie: owner,
      body: { name: 'PT Wajib Pajak', pkp: true },
    })
    expect(res.status).toBe(400)
  })

  it('saves PKP status and PIC, and edits them', async () => {
    const created = await json<Customer>(
      call('/api/customers', {
        method: 'POST',
        cookie: estimator,
        body: {
          name: 'PT Baja Utama',
          pkp: true,
          npwp: '01.234.567.8-901.000',
          contactName: 'Bu Rina',
        },
      }),
      201,
    )
    expect(created).toMatchObject({ pkp: true, contactName: 'Bu Rina' })
    const updated = await json<Customer>(
      call(`/api/customers/${created.id}`, {
        method: 'PUT',
        cookie: owner,
        body: { name: 'PT Baja Utama Tbk', pkp: false, npwp: '', contactName: 'Pak Andi' },
      }),
    )
    expect(updated).toMatchObject({ name: 'PT Baja Utama Tbk', pkp: false, npwp: null })
    const list = await json<Customer[]>(call('/api/customers', { cookie: owner }))
    expect(list.find((c) => c.id === created.id)).toMatchObject({
      contactName: 'Pak Andi',
      uses: 0,
    })
  })

  it('deletes an unused customer but keeps one a quote points at', async () => {
    const unused = await json<Customer>(
      call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'Salah input' } }),
      201,
    )
    expect(
      (await call(`/api/customers/${unused.id}`, { method: 'DELETE', cookie: owner })).status,
    ).toBe(204)

    const used = await json<Customer>(
      call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Dipakai' } }),
      201,
    )
    await json(
      call('/api/quotes', {
        method: 'POST',
        cookie: owner,
        body: {
          customerId: used.id,
          subject: 'Kanopi',
          issueDate: '2026-12-08',
          validUntil: '2026-12-22',
          taxMode: 'none',
          items: [{ description: 'Kanopi', qty: '1', unit: 'ls', unitPrice: '1.000.000' }],
        },
      }),
      201,
    )
    const list = await json<Customer[]>(call('/api/customers', { cookie: owner }))
    expect(list.find((c) => c.id === used.id)?.uses).toBe(1)
    const refused = await json<{ message: string }>(
      call(`/api/customers/${used.id}`, { method: 'DELETE', cookie: owner }),
      409,
    )
    expect(refused.message).toMatch(/dipakai di 1 dokumen/)
  })

  it('lets only customer editors change customers', async () => {
    const [someone] = await json<Customer[]>(call('/api/customers', { cookie: owner }))
    const res = await call(`/api/customers/${someone?.id}`, {
      method: 'PUT',
      cookie: field,
      body: { name: 'Diubah lapangan' },
    })
    expect(res.status).toBe(403)
    // Another tenant can't see it.
    const foreign = await call(`/api/customers/${someone?.id}`, {
      method: 'PUT',
      cookie: stranger,
      body: { name: 'Diubah orang lain' },
    })
    expect(foreign.status).toBe(404)
  })
})

describe('vendors', () => {
  let vendor: Vendor

  it('records vendors and what was paid to them', async () => {
    vendor = await json<Vendor>(
      call('/api/vendors', {
        method: 'POST',
        cookie: finance,
        body: {
          name: 'Toko Besi Sumber Rejeki',
          supplies: 'WF, plat',
          bankName: 'BCA',
          bankAccount: '1234567890',
          bankHolder: 'Sumber Rejeki',
        },
      }),
      201,
    )
    await json(
      call('/api/cash/transactions', { method: 'POST', cookie: owner, body: expense(vendor.id) }),
      201,
    )
    await json(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: expense(vendor.id, '500.000'),
      }),
      201,
    )
    const list = await json<Vendor[]>(call('/api/vendors', { cookie: owner }))
    expect(list.find((v) => v.id === vendor.id)).toMatchObject({
      payments: 2,
      totalPaid: '2000000.00',
      lastPaidOn: '2026-12-08',
    })
    // The cash book filtered by vendor covers all time.
    const book = await json<Book>(
      call(`/api/cash/transactions?vendor=${vendor.id}`, { cookie: owner }),
    )
    expect(book.rows).toHaveLength(2)
    expect(book.rows[0]?.vendor).toEqual({ id: vendor.id, name: 'Toko Besi Sumber Rejeki' })
  })

  it('drops the vendor from money in', async () => {
    const created = await json<{ vendor: unknown }>(
      call('/api/cash/transactions', {
        method: 'POST',
        cookie: owner,
        body: { ...expense(vendor.id), direction: 'in', categoryId: inCategoryId },
      }),
      201,
    )
    expect(created.vendor).toBeNull()
  })

  it('keeps a vendor with history: deactivate instead of delete', async () => {
    const res = await call(`/api/vendors/${vendor.id}`, { method: 'DELETE', cookie: owner })
    expect(res.status).toBe(409)
    await json(
      call(`/api/vendors/${vendor.id}`, {
        method: 'PUT',
        cookie: owner,
        body: { name: vendor.name, active: false },
      }),
    )
    const blocked = await call('/api/cash/transactions', {
      method: 'POST',
      cookie: owner,
      body: expense(vendor.id),
    })
    expect(blocked.status).toBe(422)
    // An old transaction can still be edited with its now inactive vendor.
    const book = await json<Book>(
      call(`/api/cash/transactions?vendor=${vendor.id}`, { cookie: owner }),
    )
    const old = book.rows[0]?.id
    await json(
      call(`/api/cash/transactions/${old}`, {
        method: 'PUT',
        cookie: owner,
        body: expense(vendor.id, '1.600.000'),
      }),
    )

    const unused = await json<Vendor>(
      call('/api/vendors', { method: 'POST', cookie: owner, body: { name: 'Salah input' } }),
      201,
    )
    expect(
      (await call(`/api/vendors/${unused.id}`, { method: 'DELETE', cookie: owner })).status,
    ).toBe(204)
  })

  it('shows field staff vendor names only, for the picker', async () => {
    const options = await json<{ id: string; name: string }[]>(
      call('/api/vendors/options', { cookie: field }),
    )
    expect(options.map((o) => o.name)).toContain('Toko Besi Sumber Rejeki')
    expect(options[0]).not.toHaveProperty('totalPaid')
    expect((await call('/api/vendors', { cookie: field })).status).toBe(403)
    expect(
      (await call('/api/vendors', { method: 'POST', cookie: estimator, body: { name: 'X' } }))
        .status,
    ).toBe(403)
  })

  it("won't take another tenant's vendor", async () => {
    const theirs = await json<Vendor>(
      call('/api/vendors', { method: 'POST', cookie: stranger, body: { name: 'Vendor lain' } }),
      201,
    )
    const res = await call('/api/cash/transactions', {
      method: 'POST',
      cookie: owner,
      body: expense(theirs.id),
    })
    expect(res.status).toBe(422)
  })
})

describe('service rates', () => {
  it('starts every tenant with the built-in rates at 0', async () => {
    const rates = await json<Rate[]>(call('/api/service-rates', { cookie: estimator }))
    expect(rates.length).toBeGreaterThanOrEqual(10)
    expect(rates.every((r) => r.code && r.price === '0.00')).toBe(true)
    expect(rates.find((r) => r.code === 'labor-fabrication')).toMatchObject({
      section: 'labor',
      basis: 'per_kg',
      unit: 'kg',
    })
    // Opening the catalog again doesn't seed twice.
    const again = await json<Rate[]>(call('/api/service-rates', { cookie: owner }))
    expect(again).toHaveLength(rates.length)
  })

  it('prices rates in bulk and adds the tenant’s own', async () => {
    const rates = await json<Rate[]>(call('/api/service-rates', { cookie: owner }))
    const fabrication = rates.find((r) => r.code === 'labor-fabrication')
    await json(
      call('/api/service-rates/prices', {
        method: 'PUT',
        cookie: estimator,
        body: { prices: [{ id: fabrication?.id, price: '3.500' }] },
      }),
    )
    const own = await json<Rate>(
      call('/api/service-rates', {
        method: 'POST',
        cookie: estimator,
        body: {
          section: 'subcontract',
          name: 'Powder coating',
          basis: 'per_kg',
          unit: 'm²',
          price: '4.000',
        },
      }),
      201,
    )
    // A per-kg rate is always in kg.
    expect(own).toMatchObject({ unit: 'kg', price: '4000.00', code: null })
    const after = await json<Rate[]>(call('/api/service-rates', { cookie: owner }))
    expect(after.find((r) => r.id === fabrication?.id)?.price).toBe('3500.00')

    expect(
      (await call(`/api/service-rates/${fabrication?.id}`, { method: 'DELETE', cookie: owner }))
        .status,
    ).toBe(409)
    expect(
      (await call(`/api/service-rates/${own.id}`, { method: 'DELETE', cookie: owner })).status,
    ).toBe(204)
  })

  it('only takes labor, subcontract and transport rates', async () => {
    const res = await call('/api/service-rates', {
      method: 'POST',
      cookie: owner,
      body: { section: 'material', name: 'Besi', basis: 'unit', unit: 'kg', price: '1' },
    })
    expect(res.status).toBe(400)
  })

  it('is hidden from roles without costing access', async () => {
    expect((await call('/api/service-rates', { cookie: field })).status).toBe(403)
    expect(
      (
        await call('/api/service-rates', {
          method: 'POST',
          cookie: finance,
          body: { section: 'labor', name: 'X', basis: 'unit', unit: 'HOK', price: '1' },
        })
      ).status,
    ).toBe(403)
  })
})

describe('audit of master data', () => {
  it('logs vendor and own-rate changes but not the seeded catalog', async () => {
    const log = await json<{ rows: { entity: string; action: string; label: string | null }[] }>(
      call('/api/audit', { cookie: owner }),
    )
    const vendorRows = log.rows.filter((r) => r.entity === 'vendors')
    expect(vendorRows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['insert', 'update', 'delete']),
    )
    const rateRows = log.rows.filter((r) => r.entity === 'service_rates')
    // Price update of a built-in, insert and delete of the own rate; no seed inserts.
    expect(rateRows.filter((r) => r.action === 'insert').map((r) => r.label)).toEqual([
      'Powder coating',
    ])
    expect(rateRows.some((r) => r.action === 'update' && r.label === 'Upah fabrikasi')).toBe(true)
  })
})
