import { addDays, todayIn } from '@fabrikasi/core'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { and, asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { type EmailMessage, senderAddress, setEmailSender } from '../src/email'
import { addMember, call, cleanup, json, signUpWithTenantInfo } from './helpers'

type Quote = {
  id: string
  number: string
  status: string
  link: { token: string; lastEmailedAt: string | null; lastEmailedTo: string | null } | null
}

// The audit log is read as the owner role, outside any tenant.
const adminDb = createDb(process.env.DATABASE_URL_ADMIN ?? '')
let owner = ''
let tenantId = ''
let viewer = ''
let draftId = ''
let sent: Quote
const outbox: EmailMessage[] = []

const message = {
  to: ['pembelian@mitra.test'],
  cc: ['direktur@mitra.test'],
  subject: 'Penawaran rangka atap\ngudang',
  message: 'Yth. Bapak, berikut penawaran kami.',
}

async function newQuote(subject: string) {
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Mitra Logam' } }),
    201,
  )
  const today = todayIn()
  return json<Quote>(
    call('/api/quotes', {
      method: 'POST',
      cookie: owner,
      body: {
        customerId: customer.id,
        subject,
        issueDate: today,
        validUntil: addDays(today, 14),
        taxMode: 'none',
        items: [{ description: 'Rangka WF', qty: '1', unit: 'ls', unitPrice: '75.000.000' }],
      },
    }),
    201,
  )
}

beforeAll(async () => {
  const info = await signUpWithTenantInfo('email-owner')
  owner = info.cookie
  tenantId = info.orgId
  viewer = await addMember(owner, 'email-viewer', 'viewer')
  const { company } = await json<{ company: Record<string, unknown> }>(
    call('/api/settings', { cookie: owner }),
  )
  await json(
    call('/api/settings/company', {
      method: 'PUT',
      cookie: owner,
      body: {
        ...company,
        pkpDate: company.pkpDate ?? '',
        name: 'CV "Baja", Prima',
        email: 'halo@baja.test',
      },
    }),
  )
  draftId = (await newQuote('Kanopi')).id
  const quote = await newQuote('Rangka atap')
  sent = await json<Quote>(
    call(`/api/quotes/${quote.id}/transition`, {
      method: 'POST',
      cookie: owner,
      body: { action: 'send' },
    }),
  )
})

afterEach(() => {
  setEmailSender(null)
  outbox.length = 0
})

afterAll(async () => {
  await cleanup()
  await adminDb.$client.end()
})

const send = (id: string, cookie = owner, body: object = message) =>
  call(`/api/quotes/${id}/email`, { method: 'POST', cookie, body })

describe('emailing a quote', () => {
  it('says so when the server has no email account', async () => {
    const res = await send(sent.id)
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ error: 'email_disabled' })
  })

  it('sends the PDF from the business, with replies going to its inbox', async () => {
    setEmailSender(async (m) => {
      outbox.push(m)
    })
    const updated = await json<Quote>(send(sent.id))

    expect(outbox).toHaveLength(1)
    const [mail] = outbox
    expect(mail).toMatchObject({
      to: ['pembelian@mitra.test'],
      cc: ['direktur@mitra.test'],
      subject: 'Penawaran rangka atap gudang',
      fromName: 'CV "Baja", Prima',
      replyTo: 'halo@baja.test',
    })
    expect(mail?.attachments?.[0]?.filename).toBe(
      `Penawaran ${sent.number.replaceAll('/', '-')}.pdf`,
    )
    expect(
      Buffer.from(mail?.attachments?.[0]?.content ?? [])
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-')

    expect(updated.link?.lastEmailedTo).toBe('pembelian@mitra.test')
    expect(updated.link?.lastEmailedAt).toBeTruthy()
    const [entry] = await adminDb
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.tenantId, tenantId), eq(schema.auditLog.entity, 'quote_emails')),
      )
    expect(entry).toMatchObject({
      action: 'insert',
      entityId: sent.id,
      label: sent.number,
      actorName: 'User email-owner',
    })
    expect(entry?.changes).toMatchObject({ to: 'pembelian@mitra.test', pdf: true })
  })

  it('leaves the PDF out when asked', async () => {
    setEmailSender(async (m) => {
      outbox.push(m)
    })
    await json(send(sent.id, owner, { ...message, cc: [], attachPdf: false }))
    expect(outbox[0]?.attachments).toEqual([])
  })

  it('refuses drafts, bad addresses and members who may not edit quotes', async () => {
    setEmailSender(async (m) => {
      outbox.push(m)
    })
    expect((await send(draftId)).status).toBe(409)
    expect((await send(sent.id, owner, { ...message, to: ['bukan-email'] })).status).toBe(400)
    expect((await send(sent.id, owner, { ...message, to: [] })).status).toBe(400)
    expect((await send(sent.id, viewer)).status).toBe(403)
    expect(outbox).toHaveLength(0)
  })

  it('reports a failed delivery without recording it', async () => {
    setEmailSender(async () => {
      throw new Error('Resend 500')
    })
    const before = await json<Quote>(call(`/api/quotes/${sent.id}`, { cookie: owner }))
    const res = await send(sent.id, owner, { ...message, to: ['lain@mitra.test'] })
    expect(res.status).toBe(502)
    const after = await json<Quote>(call(`/api/quotes/${sent.id}`, { cookie: owner }))
    expect(after.link?.lastEmailedTo).toBe(before.link?.lastEmailedTo)
    // Nor counted against the sending limits.
    expect(await sends()).toEqual([2, 1])
  })
})

/** Addresses per counted send of the tenant, oldest first. */
async function sends() {
  const rows = await adminDb
    .select({ recipients: schema.emailSends.recipients })
    .from(schema.emailSends)
    .where(eq(schema.emailSends.tenantId, tenantId))
    .orderBy(asc(schema.emailSends.createdAt))
  return rows.map((r) => r.recipients)
}

describe('sending limits', () => {
  it('stops one member after 10 emails in 10 minutes, and says when to try again', async () => {
    setEmailSender(async (m) => {
      outbox.push(m)
    })
    // Two went out above; eight more fit.
    for (let i = 0; i < 8; i++) {
      await json(send(sent.id, owner, { ...message, cc: [] }))
    }
    const res = await send(sent.id, owner, { ...message, cc: [] })
    expect(res.status).toBe(429)
    const body = (await res.json()) as { error: string; message: string }
    expect(body.error).toBe('rate_limited')
    expect(body.message).toContain('10 email dalam 10 menit')
    expect(body.message).toMatch(/Coba kirim lagi (besok )?pukul \d{2}\.\d{2}/)
    expect(outbox).toHaveLength(8)
  })

  it('caps the addresses a business sends per hour and per day', async () => {
    setEmailSender(async (m) => {
      outbox.push(m)
    })
    const editor = await addMember(owner, 'email-estimator', 'estimator')
    // Earlier sends this hour (11 addresses so far) plus these make 29.
    await withTenant(adminDb, tenantId, (tx) =>
      tx.insert(schema.emailSends).values({ userId: null, recipients: 18 }),
    )
    const hourly = await send(sent.id, editor)
    expect(hourly.status).toBe(429)
    expect(((await hourly.json()) as { message: string }).message).toContain(
      '30 alamat email per jam',
    )
    await json(send(sent.id, editor, { ...message, cc: [] }))

    // Sends from earlier today fill the day.
    await withTenant(adminDb, tenantId, (tx) =>
      tx.insert(schema.emailSends).values({
        userId: null,
        recipients: 170,
        createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      }),
    )
    const daily = await send(sent.id, editor, { ...message, cc: [] })
    expect(daily.status).toBe(429)
    expect(((await daily.json()) as { message: string }).message).toContain(
      '200 alamat email per 24 jam',
    )
  })

  it('counts emails sent at the same moment one at a time', async () => {
    setEmailSender(async (m) => {
      outbox.push(m)
    })
    const other = await signUpWithTenantInfo('email-burst')
    const customer = await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: other.cookie, body: { name: 'PT B' } }),
      201,
    )
    const today = todayIn()
    const draft = await json<Quote>(
      call('/api/quotes', {
        method: 'POST',
        cookie: other.cookie,
        body: {
          customerId: customer.id,
          subject: 'Pagar',
          issueDate: today,
          validUntil: addDays(today, 14),
          taxMode: 'none',
          items: [{ description: 'Pagar', qty: '1', unit: 'ls', unitPrice: '1.000.000' }],
        },
      }),
      201,
    )
    await json(
      call(`/api/quotes/${draft.id}/transition`, {
        method: 'POST',
        cookie: other.cookie,
        body: { action: 'send' },
      }),
    )
    const statuses = await Promise.all(
      Array.from({ length: 13 }, () =>
        send(draft.id, other.cookie, { ...message, cc: [] }).then((r) => r.status),
      ),
    )
    expect(statuses.filter((s) => s === 200)).toHaveLength(10)
    expect(statuses.filter((s) => s === 429)).toHaveLength(3)
  })
})

describe('sender address', () => {
  it('keeps the platform address and quotes the business name', () => {
    expect(senderAddress('Fabrikasi <noreply@fabrikasi.test>', 'CV "Baja", Prima')).toBe(
      '"CV \\"Baja\\", Prima" <noreply@fabrikasi.test>',
    )
    expect(senderAddress('noreply@fabrikasi.test', 'PT A')).toBe('"PT A" <noreply@fabrikasi.test>')
    expect(senderAddress('noreply@fabrikasi.test')).toBe('noreply@fabrikasi.test')
  })
})
