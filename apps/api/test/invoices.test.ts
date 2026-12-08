import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, pdf, png, signUpWithTenant, upload } from './helpers'

type Invoice = {
  id: string
  number: string
  status: string
  total: string
  retention: string
  amountDue: string
  balance: string
  payments: {
    id: string
    receiptNumber: string
    settled: string
    withholdingSlip: { id: string } | null
  }[]
}
type Defaults = { values: Record<string, unknown> }

let owner = ''
let finance = ''
let viewer = ''
let field = ''
let estimator = ''
let projectId = ''
let invoiceId = ''

beforeAll(async () => {
  owner = await signUpWithTenant('inv-owner')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Tagih' } }),
    201,
  )
  const project = await json<{ id: string; terms: { id: string }[] }>(
    call('/api/projects', {
      method: 'POST',
      cookie: owner,
      body: {
        name: 'Conveyor frame',
        customerId: customer.id,
        contractValue: '20.000.000',
        taxMode: 'ppn',
        retentionPercent: '5',
        terms: [
          { label: 'DP', percent: '50' },
          { label: 'Pelunasan', percent: '50' },
        ],
      },
    }),
    201,
  )
  projectId = project.id
  const defaults = await json<Defaults>(
    call(`/api/invoices/defaults?term=${project.terms[0]?.id}`, { cookie: owner }),
  )
  const invoice = await json<Invoice>(
    call('/api/invoices', { method: 'POST', cookie: owner, body: defaults.values }),
    201,
  )
  invoiceId = invoice.id
  expect(invoice).toMatchObject({
    total: '11200000.00',
    retention: '500000.00',
    amountDue: '10700000.00',
  })
  finance = await addMember(owner, 'inv-finance', 'finance')
  viewer = await addMember(owner, 'inv-viewer', 'viewer')
  field = await addMember(owner, 'inv-field', 'field')
  estimator = await addMember(owner, 'inv-estimator', 'estimator')
})

afterAll(cleanup)

describe('invoices API', () => {
  it('lets finance record a payment with a bukti potong, booked as cash in', async () => {
    const accounts = await json<{ accounts: { id: string }[] }>(
      call(`/api/invoices/${invoiceId}/payments/defaults`, { cookie: finance }),
    )
    const slip = await json<{ id: string }>(
      upload(finance, { bytes: png, name: 'bukti-potong.png' }, 'withholding_slip'),
      201,
    )
    const paid = await json<Invoice>(
      call(`/api/invoices/${invoiceId}/payments`, {
        method: 'POST',
        cookie: finance,
        body: {
          date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()),
          accountId: accounts.accounts[0]?.id,
          amount: '10.500.000',
          withholdingKind: 'pph23',
          withholdingRate: '2',
          withholdingBase: '10.000.000',
          withholdingAmount: '200.000',
          withholdingSlipFileId: slip.id,
        },
      }),
      201,
    )
    expect(paid).toMatchObject({ status: 'paid', balance: '0.00' })
    expect(paid.payments[0]).toMatchObject({
      settled: '10700000.00',
      withholdingSlip: { id: slip.id },
    })

    // The cash book shows it, but it can only be changed through the invoice.
    const book = await json<{ rows: { id: string; source: string }[] }>(
      call(`/api/cash/transactions?account=${accounts.accounts[0]?.id}`, { cookie: finance }),
    )
    const cashIn = book.rows.find((r) => r.source === 'invoice_payment')
    expect(cashIn).toBeTruthy()
    const remove = await call(`/api/cash/transactions/${cashIn?.id}`, {
      method: 'DELETE',
      cookie: finance,
    })
    expect(remove.status).toBe(409)

    // A viewer may read the slip; field staff may not.
    expect((await call(`/api/files/${slip.id}`, { cookie: viewer })).status).toBe(200)
    expect((await call(`/api/files/${slip.id}`, { cookie: field })).status).toBe(403)
  })

  it('prints the invoice and each kwitansi as PDF with the company images', async () => {
    const images: Record<string, string> = {}
    for (const kind of ['logo', 'signature', 'stamp']) {
      const file = await json<{ id: string }>(
        upload(owner, { bytes: png, name: `${kind}.png` }, kind),
        201,
      )
      images[`${kind}FileId`] = file.id
    }
    const settings = await json<{ company: Record<string, unknown> }>(
      call('/api/settings', { cookie: owner }),
    )
    await json(
      call('/api/settings/company', {
        method: 'PUT',
        cookie: owner,
        body: { ...settings.company, bankName: 'BCA', bankAccountNumber: '123 456', ...images },
      }),
    )

    const invoice = await json<Invoice>(call(`/api/invoices/${invoiceId}`, { cookie: viewer }))
    expect((await pdf(call(`/api/invoices/${invoiceId}/pdf`, { cookie: viewer }))).name).toBe(
      `Invoice ${invoice.number.replaceAll('/', '-')}.pdf`,
    )
    const payment = invoice.payments[0]
    const receipt = await pdf(
      call(`/api/invoices/${invoiceId}/payments/${payment?.id}/pdf`, { cookie: finance }),
    )
    expect(receipt.name).toBe(`Kwitansi ${payment?.receiptNumber.replaceAll('/', '-')}.pdf`)

    expect((await call(`/api/invoices/${invoiceId}/pdf`, { cookie: field })).status).toBe(403)
    const missing = await call(
      `/api/invoices/${invoiceId}/payments/00000000-0000-4000-8000-000000000000/pdf`,
      { cookie: owner },
    )
    expect(missing.status).toBe(404)
  })

  it('shows invoices to viewers read-only and hides them from other roles', async () => {
    expect((await call('/api/invoices', { cookie: viewer })).status).toBe(200)
    expect((await call('/api/invoices/aging', { cookie: viewer })).status).toBe(200)
    expect((await call(`/api/invoices/project/${projectId}`, { cookie: viewer })).status).toBe(200)
    const write = await call(`/api/invoices/${invoiceId}/status`, {
      method: 'POST',
      cookie: viewer,
      body: { action: 'cancel' },
    })
    expect(write.status).toBe(403)
    for (const cookie of [field, estimator]) {
      expect((await call('/api/invoices', { cookie })).status).toBe(403)
      expect((await call(`/api/invoices/${invoiceId}`, { cookie })).status).toBe(403)
    }
  })

  it('refuses a second invoice for the same termin', async () => {
    const res = await call(`/api/invoices/defaults?term=${await firstTermId()}`, { cookie: owner })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { message: string }).message).toMatch(/sudah ditagih/)
  })
})

async function firstTermId() {
  const project = await json<{ terms: { id: string }[] }>(
    call(`/api/projects/${projectId}`, { cookie: owner }),
  )
  return project.terms[0]?.id
}
