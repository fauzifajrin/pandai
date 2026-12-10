import { addDays, todayIn } from '@fabrikasi/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, pdf, signUpWithTenant } from './helpers'

type Settings = { documents: Record<string, string | number | null> }

let owner = ''
let member = ''
let quoteId = ''

/** The PDF's document title, which the Simple template sets and Klasik leaves out. */
const pdfTitle = (bytes: Uint8Array) =>
  new TextDecoder('latin1').decode(bytes).match(/\/Title \(([^)]*)\)/)?.[1] ?? null

beforeAll(async () => {
  owner = await signUpWithTenant('tpl-owner')
  member = await addMember(owner, 'tpl-member', 'member')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Mitra Logam' } }),
    201,
  )
  const today = todayIn()
  const quote = await json<{ id: string }>(
    call('/api/quotes', {
      method: 'POST',
      cookie: owner,
      body: {
        customerId: customer.id,
        subject: 'Rangka atap gudang',
        issueDate: today,
        validUntil: addDays(today, 14),
        taxMode: 'none',
        items: [{ description: 'Rangka WF', qty: '1', unit: 'ls', unitPrice: '75.000.000' }],
      },
    }),
    201,
  )
  quoteId = quote.id
})

afterAll(cleanup)

const preview = (cookie: string, query: Record<string, string>) =>
  call(`/api/settings/document-preview?${new URLSearchParams(query)}`, { cookie })

describe('document templates (FR-PDF-5)', () => {
  it('starts on Klasik and saves Simple with its colour and language', async () => {
    const before = await json<Settings>(call('/api/settings', { cookie: owner }))
    expect(before.documents).toMatchObject({
      documentTemplate: 'klasik',
      documentColor: '#111827',
      documentLanguage: 'en',
    })
    const klasik = await pdf(call(`/api/quotes/${quoteId}/pdf`, { cookie: owner }))
    expect(pdfTitle(klasik.bytes)).toBeNull()

    const bad = await call('/api/settings/documents', {
      method: 'PUT',
      cookie: owner,
      body: { ...before.documents, documentTemplate: 'simple', documentColor: 'navy' },
    })
    expect(bad.status).toBe(400)

    const saved = await json<Settings>(
      call('/api/settings/documents', {
        method: 'PUT',
        cookie: owner,
        body: {
          ...before.documents,
          documentTemplate: 'simple',
          documentColor: '#1E3A8A',
          documentLanguage: 'en',
        },
      }),
    )
    expect(saved.documents).toMatchObject({ documentTemplate: 'simple', documentColor: '#1e3a8a' })

    // The quote's own PDF now comes in Simple, with English labels.
    const simple = await pdf(call(`/api/quotes/${quoteId}/pdf`, { cookie: owner }))
    expect(pdfTitle(simple.bytes)).toMatch(/^QUOTATION /)

    await json(
      call('/api/settings/documents', {
        method: 'PUT',
        cookie: owner,
        body: { ...saved.documents, documentLanguage: 'id' },
      }),
    )
    const indonesian = await pdf(call(`/api/quotes/${quoteId}/pdf`, { cookie: owner }))
    expect(pdfTitle(indonesian.bytes)).toMatch(/^PENAWARAN HARGA /)
  })

  it('prints the kwitansi, surat jalan, BAST and PO in the chosen template', async () => {
    const today = todayIn()
    const customer = await json<{ id: string }>(
      call('/api/customers', {
        method: 'POST',
        cookie: owner,
        body: { name: 'PT Baja Prima', address: 'Jl. Pabrik 9, Cikarang' },
      }),
      201,
    )
    const project = await json<{ id: string; terms: { id: string }[] }>(
      call('/api/projects', {
        method: 'POST',
        cookie: owner,
        body: {
          name: 'Mezzanine gudang',
          customerId: customer.id,
          contractValue: '10.000.000',
          taxMode: 'none',
          terms: [{ label: 'Pelunasan', percent: '100' }],
        },
      }),
      201,
    )

    type Defaults = { values: Record<string, unknown> }
    const deliveryDefaults = await json<Defaults>(
      call(`/api/deliveries/defaults?project=${project.id}`, { cookie: owner }),
    )
    const delivery = await json<{ id: string }>(
      call('/api/deliveries', {
        method: 'POST',
        cookie: owner,
        body: {
          ...deliveryDefaults.values,
          items: [{ description: 'Kolom WF 200\nSudah dicat dasar', qty: '4', unit: 'btg' }],
        },
      }),
      201,
    )
    const bastDefaults = await json<Defaults>(
      call(`/api/basts/defaults?project=${project.id}`, { cookie: owner }),
    )
    const bast = await json<{ id: string }>(
      call('/api/basts', {
        method: 'POST',
        cookie: owner,
        body: {
          ...bastDefaults.values,
          party1Name: 'Pak Rudi',
          party2Name: 'Bu Sari',
          party2Address: 'Jl. Bengkel 2',
          location: 'Bekasi',
          progress: '100',
        },
      }),
      201,
    )
    const vendor = await json<{ id: string }>(
      call('/api/vendors', { method: 'POST', cookie: owner, body: { name: 'Toko Besi Jaya' } }),
      201,
    )
    const purchase = await json<{ id: string }>(
      call('/api/purchases', {
        method: 'POST',
        cookie: owner,
        body: {
          vendorId: vendor.id,
          projectId: project.id,
          issueDate: today,
          expectedDate: '',
          taxRate: '11',
          terms: 'Kirim ke workshop',
          items: [
            {
              description: 'Hollow 40x40',
              basis: 'kg',
              qty: '10',
              unit: 'btg',
              weightPerUnit: '9,2',
              unitPrice: '16.500',
            },
          ],
        },
      }),
      201,
    )
    const invoiceDefaults = await json<Defaults>(
      call(`/api/invoices/defaults?term=${project.terms[0]?.id}`, { cookie: owner }),
    )
    const invoice = await json<{ id: string }>(
      call('/api/invoices', { method: 'POST', cookie: owner, body: invoiceDefaults.values }),
      201,
    )
    const accounts = await json<{ accounts: { id: string }[] }>(
      call(`/api/invoices/${invoice.id}/payments/defaults`, { cookie: owner }),
    )
    const paid = await json<{ payments: { id: string }[] }>(
      call(`/api/invoices/${invoice.id}/payments`, {
        method: 'POST',
        cookie: owner,
        body: { date: today, accountId: accounts.accounts[0]?.id, amount: '10.000.000' },
      }),
      201,
    )
    const receiptUrl = `/api/invoices/${invoice.id}/payments/${paid.payments[0]?.id}/pdf`

    const titles = async () => {
      const urls = [
        receiptUrl,
        `/api/deliveries/${delivery.id}/pdf`,
        `/api/basts/${bast.id}/pdf`,
        `/api/purchases/${purchase.id}/pdf`,
      ]
      const files = await Promise.all(urls.map((url) => pdf(call(url, { cookie: owner }))))
      return files.map((file) => pdfTitle(file.bytes)?.replace(/ .*$/, '') ?? null)
    }
    const save = async (documents: Record<string, string>) => {
      const current = await json<Settings>(call('/api/settings', { cookie: owner }))
      await json(
        call('/api/settings/documents', {
          method: 'PUT',
          cookie: owner,
          body: { ...current.documents, ...documents },
        }),
      )
    }

    await save({ documentTemplate: 'simple', documentLanguage: 'en' })
    expect(await titles()).toEqual(['RECEIPT', 'DELIVERY', 'HANDOVER', 'PURCHASE'])
    await save({ documentLanguage: 'id' })
    expect(await titles()).toEqual(['KWITANSI', 'SURAT', 'BERITA', 'PURCHASE'])
    // Klasik is drawn as before, without a document title.
    await save({ documentTemplate: 'klasik' })
    expect(await titles()).toEqual([null, null, null, null])
  })

  it('previews a sample of every document in any template before saving', async () => {
    const quote = await pdf(
      preview(member, { doc: 'quote', template: 'simple', color: '#0f766e', language: 'en' }),
    )
    expect(quote.name).toBe('Contoh penawaran.pdf')
    expect(pdfTitle(quote.bytes)).toMatch(/^QUOTATION /)

    const invoice = await pdf(
      preview(member, { doc: 'invoice', template: 'simple', color: '#0f766e', language: 'en' }),
    )
    expect(invoice.name).toBe('Contoh invoice.pdf')
    expect(pdfTitle(invoice.bytes)).toMatch(/^INVOICE /)

    const others = [
      ['receipt', 'Contoh kwitansi.pdf', /^RECEIPT /, /^KWITANSI /],
      ['delivery', 'Contoh surat jalan.pdf', /^DELIVERY ORDER /, /^SURAT JALAN /],
      ['bast', 'Contoh BAST.pdf', /^HANDOVER CERTIFICATE /, /^BERITA ACARA SERAH TERIMA /],
      ['purchase', 'Contoh PO.pdf', /^PURCHASE ORDER /, /^PURCHASE ORDER /],
    ] as const
    for (const [doc, name, english, indonesian] of others) {
      const en = await pdf(
        preview(member, { doc, template: 'simple', color: '#111827', language: 'en' }),
      )
      expect(en.name).toBe(name)
      expect(pdfTitle(en.bytes)).toMatch(english)
      const id = await pdf(
        preview(member, { doc, template: 'simple', color: '#111827', language: 'id' }),
      )
      expect(pdfTitle(id.bytes)).toMatch(indonesian)
    }

    for (const doc of ['quote', 'receipt', 'bast']) {
      const klasik = await pdf(
        preview(member, { doc, template: 'klasik', color: '#111827', language: 'en' }),
      )
      expect(pdfTitle(klasik.bytes)).toBeNull()
    }

    const bad = await preview(member, {
      doc: 'quote',
      template: 'fancy',
      color: '#111827',
      language: 'en',
    })
    expect(bad.status).toBe(400)
    const anonymous = await preview('', {
      doc: 'quote',
      template: 'simple',
      color: '#111827',
      language: 'en',
    })
    expect(anonymous.status).toBe(401)
  })

  it("doesn't let a member change the template", async () => {
    const current = await json<Settings>(call('/api/settings', { cookie: member }))
    const res = await call('/api/settings/documents', {
      method: 'PUT',
      cookie: member,
      body: { ...current.documents, documentTemplate: 'klasik' },
    })
    expect(res.status).toBe(403)
  })
})
