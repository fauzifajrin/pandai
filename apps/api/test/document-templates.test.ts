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

  it('previews a sample quote and invoice in any template before saving', async () => {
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

    const klasik = await pdf(
      preview(member, { doc: 'quote', template: 'klasik', color: '#111827', language: 'en' }),
    )
    expect(pdfTitle(klasik.bytes)).toBeNull()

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
