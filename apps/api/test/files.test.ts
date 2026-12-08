import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, png, signUpWithTenant, upload } from './helpers'

type FileRecord = { id: string; kind: string; name: string; contentType: string; size: number }

let owner = ''
let stranger = ''

beforeAll(async () => {
  owner = await signUpWithTenant('file-owner')
  stranger = await signUpWithTenant('file-stranger')
})

afterAll(cleanup)

describe('files API', () => {
  it('stores an upload and serves it back to the same tenant only', async () => {
    const file = await json<FileRecord>(
      upload(owner, { bytes: png, name: 'logo baja.png', type: 'image/png' }, 'logo'),
      201,
    )
    expect(file).toMatchObject({ kind: 'logo', name: 'logo baja.png', contentType: 'image/png' })

    const res = await call(`/api/files/${file.id}`, { cookie: owner })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('content-disposition')).toContain("filename*=UTF-8''logo%20baja.png")
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png)

    expect((await call(`/api/files/${file.id}`, { cookie: stranger })).status).toBe(404)
    expect((await call(`/api/files/${file.id}`)).status).toBe(401)
  })

  it('checks the content, not the name or the declared type', async () => {
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>')
    const fake = await upload(owner, { bytes: html, name: 'logo.png', type: 'image/png' }, 'logo')
    expect(fake.status).toBe(422)

    // A real PDF is fine for a PO but not as a logo.
    const pdf = new TextEncoder().encode('%PDF-1.4\n%fake but signed\n')
    expect((await upload(owner, { bytes: pdf, name: 'po.pdf' }, 'logo')).status).toBe(422)
    const po = await json<FileRecord>(upload(owner, { bytes: pdf, name: 'po.pdf' }, 'po'), 201)
    expect(po.contentType).toBe('application/pdf')
  })

  it('refuses files over the size limit for their kind', async () => {
    const big = new Uint8Array(3 * 1024 * 1024)
    big.set(png)
    const res = await upload(owner, { bytes: big, name: 'besar.png' }, 'logo')
    expect(res.status).toBe(422)
    expect(((await res.json()) as { message: string }).message).toBe('Ukuran file maksimal 2 MB')
  })

  it('links a logo to the company and shows it on public quote links', async () => {
    const logo = await json<FileRecord>(
      upload(owner, { bytes: png, name: 'logo.png' }, 'logo'),
      201,
    )
    const settings = await json<{ company: Record<string, unknown> }>(
      call('/api/settings', { cookie: owner }),
    )
    const saved = await json<{ company: { logoFileId: string | null; documentCity: string } }>(
      call('/api/settings/company', {
        method: 'PUT',
        cookie: owner,
        body: { ...settings.company, logoFileId: logo.id, documentCity: 'Bekasi' },
      }),
    )
    expect(saved.company).toMatchObject({ logoFileId: logo.id, documentCity: 'Bekasi' })

    // Another tenant's file can't be linked.
    const foreign = await json<FileRecord>(
      upload(stranger, { bytes: png, name: 'x.png' }, 'logo'),
      201,
    )
    const stolen = await call('/api/settings/company', {
      method: 'PUT',
      cookie: owner,
      body: { ...settings.company, logoFileId: foreign.id },
    })
    expect(stolen.status).toBe(422)

    // The logo is served through the public link of a sent quote.
    const customer = await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Logo' } }),
      201,
    )
    const quote = await json<{ id: string }>(
      call('/api/quotes', {
        method: 'POST',
        cookie: owner,
        body: {
          customerId: customer.id,
          subject: 'Pagar',
          issueDate: '2026-12-08',
          validUntil: '2026-12-31',
          taxMode: 'none',
          items: [{ description: 'Pagar', qty: '1', unit: 'ls', unitPrice: '1000' }],
        },
      }),
      201,
    )
    const sent = await json<{ link: { token: string } }>(
      call(`/api/quotes/${quote.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'send' },
      }),
    )
    const view = await json<{ company: { logoVersion: string | null } }>(
      call(`/api/public/quotes/${sent.link.token}`),
    )
    expect(view.company.logoVersion).toBe(logo.id)
    const res = await call(`/api/public/quotes/${sent.link.token}/logo`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('public')
    expect((await call('/api/public/quotes/not-a-token/logo')).status).toBe(404)
  })
})
