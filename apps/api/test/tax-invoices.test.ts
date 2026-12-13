import { createTaxInvoiceReminders } from '@fabrikasi/core'
import { addDays, todayIn } from '@fabrikasi/core/numbering'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '../src/db'
import { addMember, call, cleanup, json, signUpWithTenantInfo } from './helpers'

type Row = {
  id: string
  number: string
  status: 'ready' | 'incomplete' | 'exported' | 'done' | 'cancelled'
  issues: string[]
  taxInvoiceNumber: string | null
}
type Period = {
  month: string
  deadline: string
  rows: Row[]
  drafts: number
  totals: { taxBase: string; tax: string; withoutNumber: number; live: number; toCancel: number }
  seller: { issues: string[] }
  exportBlocked: string | null
}

const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
const month = '2026-11'
let owner = { cookie: '', orgId: '' }
let finance = ''
let estimator = ''
const ids = { pt: '', person: '', draft: '', noTax: '' }

const period = (cookie = owner.cookie) =>
  json<Period>(call(`/api/tax-invoices?month=${month}`, { cookie }))
const exportXml = (invoiceIds: string[], cookie = owner.cookie) =>
  call('/api/tax-invoices/export', { method: 'POST', cookie, body: { ids: invoiceIds } })

async function customer(body: Record<string, unknown>) {
  return (
    await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: owner.cookie, body }),
      201,
    )
  ).id
}

async function invoice(customerId: string, taxMode: string, send = true) {
  const created = await json<{ id: string }>(
    call('/api/invoices', {
      method: 'POST',
      cookie: owner.cookie,
      body: {
        kind: 'regular',
        customerId,
        subject: 'Railing tangga',
        issueDate: `${month}-10`,
        dueDate: `${month}-30`,
        taxMode,
        items: [
          {
            description: 'Railing SS304',
            qty: '12,5',
            unit: "m'",
            unitPrice: '850.000',
            discount: '125.000',
          },
          { description: 'Pasang', qty: '1', unit: 'ls', unitPrice: '500.000' },
        ],
      },
    }),
    201,
  )
  if (send) {
    await json(
      call(`/api/invoices/${created.id}/status`, {
        method: 'POST',
        cookie: owner.cookie,
        body: { action: 'send' },
      }),
    )
  }
  return created.id
}

/** Ends the trial on a paid Bisnis period, the plan with the Coretax export. */
async function bisnis() {
  const today = todayIn()
  await admin
    .update(schema.subscriptions)
    .set({ trialEndsOn: addDays(today, -1) })
    .where(eq(schema.subscriptions.tenantId, owner.orgId))
  await admin.insert(schema.subscriptionInvoices).values({
    tenantId: owner.orgId,
    plan: 'bisnis',
    cycle: 'monthly',
    addons: [],
    periodStart: addDays(today, -1),
    periodEnd: addDays(today, 28),
    subtotal: '1490000',
    ppn: '0',
    total: '1490000',
    dueDate: today,
    status: 'paid',
    paidAt: new Date(),
  })
}

beforeAll(async () => {
  owner = await signUpWithTenantInfo('faktur-owner')
  finance = await addMember(owner.cookie, 'faktur-finance', 'finance')
  estimator = await addMember(owner.cookie, 'faktur-estimator', 'estimator')
  ids.pt = await invoice(
    await customer({
      name: 'PT Air & Bersih',
      address: 'Jl. Industri 8, Karawang',
      npwp: '09.876.543.2-109.800',
      pkp: true,
    }),
    'ppn_dpp_nilai_lain',
  )
  ids.person = await invoice(await customer({ name: 'Bpk. Hendra' }), 'ppn_dpp_nilai_lain')
  const third = await customer({ name: 'CV Tanpa PPN', address: 'Bekasi' })
  ids.draft = await invoice(third, 'ppn_dpp_nilai_lain', false)
  ids.noTax = await invoice(third, 'none')
})

afterAll(async () => {
  await cleanup()
  await admin.$client.end()
})

describe('faktur pajak', () => {
  it('lists the masa pajak with what each invoice still needs', async () => {
    const p = await period()
    expect(p.deadline).toBe('2026-12-20')
    expect(p.rows.map((r) => r.id).sort()).toEqual([ids.pt, ids.person].sort())
    expect(p.drafts).toBe(1)
    expect(p.seller.issues[0]).toMatch(/NPWP perusahaan/)
    expect(p.rows.find((r) => r.id === ids.pt)?.status).toBe('ready')
    const person = p.rows.find((r) => r.id === ids.person)
    expect(person?.status).toBe('incomplete')
    expect(person?.issues).toEqual([
      'NPWP pelanggan belum diisi atau tidak 15/16 digit',
      'Alamat pelanggan belum diisi',
    ])
    // 10.500.000 + 500.000 = 11.000.000; DPP nilai lain 10.083.333; PPN 1.210.000, each.
    expect(p.totals).toEqual({
      taxBase: '20166666.00',
      tax: '2420000.00',
      withoutNumber: 2,
      live: 2,
      toCancel: 0,
    })
    expect(p.exportBlocked).toMatch(/ada di paket Bisnis/)
  })

  it('keeps the XML export to the Bisnis plan', async () => {
    const res = await exportXml([ids.pt])
    expect(res.status).toBe(402)
  })

  it('exports a Coretax file once the company and customer are complete', async () => {
    await bisnis()
    const s = await json<{ company: Record<string, unknown> }>(
      call('/api/settings', { cookie: owner.cookie }),
    )
    await json(
      call('/api/settings/company', {
        method: 'PUT',
        cookie: owner.cookie,
        body: { ...s.company, npwp: '01.234.567.8-901.000', pkpDate: s.company.pkpDate ?? '' },
      }),
    )
    expect((await period()).exportBlocked).toBeNull()

    const res = await exportXml([ids.pt])
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/xml')
    expect(res.headers.get('content-disposition')).toContain('faktur-keluaran-2026-11.xml')
    const xml = await res.text()
    expect(xml).toContain('<TIN>0012345678901000</TIN>')
    expect(xml).toContain('<TaxInvoiceDate>2026-11-10</TaxInvoiceDate>')
    expect(xml).toContain('<TrxCode>04</TrxCode>')
    expect(xml).toContain('<BuyerTin>0098765432109800</BuyerTin>')
    expect(xml).toContain('<BuyerName>PT Air &amp; Bersih</BuyerName>')
    expect(xml).toContain('<Unit>UM.0013</Unit>')
    expect(xml).toContain('<OtherTaxBase>9625000.00</OtherTaxBase>')
    expect(xml).toContain('<VAT>1155000.00</VAT>')
    expect(xml).toContain('<Unit>UM.0033</Unit>')
    expect((await period()).rows.find((r) => r.id === ids.pt)?.status).toBe('exported')
  })

  it('refuses invoices that cannot be a faktur yet, naming the problem', async () => {
    const incomplete = await exportXml([ids.pt, ids.person])
    expect(incomplete.status).toBe(422)
    const body = (await incomplete.json()) as { message: string }
    expect(body.message).toMatch(/Alamat pelanggan belum diisi/)
    expect((await exportXml([ids.draft])).status).toBe(409)
    expect((await exportXml([ids.noTax])).status).toBe(409)
  })

  it('marks the faktur done when its NSFP is typed in', async () => {
    await json(
      call(`/api/invoices/${ids.pt}/tax-invoice`, {
        method: 'PUT',
        cookie: owner.cookie,
        body: { taxInvoiceNumber: '04002600000000123', taxInvoiceDate: '2026-11-10' },
      }),
    )
    const p = await period()
    expect(p.rows.find((r) => r.id === ids.pt)?.status).toBe('done')
    expect(p.totals.withoutNumber).toBe(1)
  })

  it('takes the branch and the kind of supply from the Coretax settings', async () => {
    await json(
      call('/api/tax-invoices/settings', {
        method: 'PUT',
        cookie: owner.cookie,
        body: { nitku: '000001', itemKind: 'services' },
      }),
    )
    const xml = await (await exportXml([ids.pt])).text()
    expect(xml).toContain('<SellerIDTKU>0012345678901000000001</SellerIDTKU>')
    expect(xml).toContain('<Opt>B</Opt>')
    const bad = await call('/api/tax-invoices/settings', {
      method: 'PUT',
      cookie: owner.cookie,
      body: { nitku: '123', itemKind: 'goods' },
    })
    expect(bad.status).toBe(400)
  })

  it('lets finance export but not change the settings; estimators stay out', async () => {
    expect((await exportXml([ids.pt], finance)).status).toBe(200)
    const settings = await call('/api/tax-invoices/settings', {
      method: 'PUT',
      cookie: finance,
      body: { nitku: '', itemKind: 'goods' },
    })
    expect(settings.status).toBe(403)
    expect((await call(`/api/tax-invoices?month=${month}`, { cookie: estimator })).status).toBe(403)
  })

  it('reminds before the 20th while last month has faktur without a number', async () => {
    const remind = (today: string) =>
      withTenant(db, owner.orgId, (tx) =>
        createTaxInvoiceReminders(tx, today, new Date(`${today}T08:00:00+07:00`)),
      )
    expect(await remind('2026-12-14')).toBeNull()
    expect(await remind('2026-12-15')).toEqual({ month, count: 1 })
    expect(await remind('2026-12-16')).toBeNull()
    expect(await remind('2026-12-19')).toEqual({ month, count: 1 })
    expect(await remind('2026-12-20')).toBeNull()
    expect(await remind('2026-12-21')).toBeNull()
    const bell = await json<{ items: { kind: string; title: string; body: string }[] }>(
      call('/api/notifications', { cookie: finance }),
    )
    const reminder = bell.items.find((n) => n.kind === 'tax_invoice_due')
    expect(reminder?.title).toBe(
      'Faktur pajak masa November 2026: 1 invoice belum ada nomor faktur',
    )
    expect(reminder?.body).toContain('20 Desember 2026')
  })
})

describe('faktur pajak of a changed or cancelled invoice', () => {
  it('refuses new amounts once the faktur exists, and lists a cancelled invoice to cancel its faktur', async () => {
    const buyer = await customer({
      name: 'PT Faktur Batal',
      address: 'Jl. Raya 1, Bekasi',
      npwp: '01.111.222.3-444.000',
      pkp: true,
    })
    const id = await invoice(buyer, 'ppn_dpp_nilai_lain')
    await json(
      call(`/api/invoices/${id}/tax-invoice`, {
        method: 'PUT',
        cookie: owner.cookie,
        body: { taxInvoiceNumber: '04002600000000999', taxInvoiceDate: null },
      }),
    )
    const before = await period()
    const changed = await call(`/api/invoices/${id}`, {
      method: 'PUT',
      cookie: owner.cookie,
      body: {
        kind: 'regular',
        customerId: buyer,
        subject: 'Railing tangga',
        issueDate: `${month}-10`,
        dueDate: `${month}-30`,
        taxMode: 'ppn_dpp_nilai_lain',
        items: [{ description: 'Railing SS304', qty: '1', unit: 'ls', unitPrice: '1.000.000' }],
      },
    })
    expect(changed.status).toBe(409)
    expect(((await changed.json()) as { message: string }).message).toMatch(
      /Faktur pajak 04002600000000999 sudah terbit/,
    )

    await json(
      call(`/api/invoices/${id}/status`, {
        method: 'POST',
        cookie: owner.cookie,
        body: { action: 'cancel' },
      }),
    )
    const after = await period()
    expect(after.rows.find((r) => r.id === id)?.status).toBe('cancelled')
    // Still listed, but no longer counted as PPN owed.
    expect(after.totals.tax).not.toBe(before.totals.tax)
    expect(after.totals.withoutNumber).toBe(before.totals.withoutNumber)
    expect((await exportXml([id])).status).toBe(409)

    // Cleared once the faktur is cancelled in Coretax.
    await json(
      call(`/api/invoices/${id}/tax-invoice`, {
        method: 'PUT',
        cookie: owner.cookie,
        body: { taxInvoiceNumber: null, taxInvoiceDate: null },
      }),
    )
    expect((await period()).rows.find((r) => r.id === id)).toBeUndefined()
  })
})
