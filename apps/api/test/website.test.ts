import { addDays, todayIn } from '@fabrikasi/core/numbering'
import { createDb, schema } from '@fabrikasi/db'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { app } from '../src/app'
import { env } from '../src/env'
import {
  addMember,
  call,
  cleanup,
  json,
  png,
  signUpWithTenant,
  signUpWithTenantInfo,
  upload,
} from './helpers'

type Site = {
  saved: boolean
  slug: string
  published: boolean
  addonActive: boolean
  home: boolean
  content: Record<string, unknown> & { services: unknown[]; faq: unknown[] }
}

const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
const origin = new URL(env.BETTER_AUTH_URL).origin
const today = todayIn()
let owner = { cookie: '', orgId: '' }
let estimator = ''
let other = ''
let heroId = ''
let receiptId = ''
let projectId = ''
let slug = ''

/** A page or file of a public site, as a visitor (no cookie) or a signed-in member. */
const visit = (path: string, init: { cookie?: string; headers?: Record<string, string> } = {}) =>
  app.request(`${origin}${path}`, {
    headers: { ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers },
  })

const sendLead = (body: Record<string, unknown>, ip = '203.0.113.1') =>
  app.request(`${origin}/w/${slug}/lead`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  })

const getSite = (cookie = owner.cookie) => json<Site>(call('/api/website', { cookie }))
const save = (content: Record<string, unknown>, cookie = owner.cookie, s = slug) =>
  call('/api/website', { method: 'PUT', cookie, body: { slug: s, content } })

/** Ends the trial and pays for today's period, with or without the Website add-on. */
async function paidPeriod(addons: string[]) {
  await admin
    .update(schema.subscriptions)
    .set({ trialEndsOn: addDays(today, -1) })
    .where(eq(schema.subscriptions.tenantId, owner.orgId))
  await admin
    .delete(schema.subscriptionInvoices)
    .where(eq(schema.subscriptionInvoices.tenantId, owner.orgId))
  await admin.insert(schema.subscriptionInvoices).values({
    tenantId: owner.orgId,
    plan: 'pro',
    cycle: 'monthly',
    addons,
    periodStart: addDays(today, -1),
    periodEnd: addDays(today, 28),
    subtotal: '699000',
    ppn: '0',
    total: '699000',
    dueDate: today,
    status: 'paid',
    paidAt: new Date(),
  })
}

beforeAll(async () => {
  owner = await signUpWithTenantInfo('website-owner')
  estimator = await addMember(owner.cookie, 'website-estimator', 'estimator')
  other = await signUpWithTenant('website-other')
  heroId = (
    await json<{ id: string }>(
      upload(owner.cookie, { bytes: png, name: 'hero.png' }, 'website'),
      201,
    )
  ).id
  receiptId = (
    await json<{ id: string }>(
      upload(owner.cookie, { bytes: png, name: 'nota.png' }, 'receipt'),
      201,
    )
  ).id
  const customer = await json<{ id: string }>(
    call('/api/customers', {
      method: 'POST',
      cookie: owner.cookie,
      body: { name: 'PT Klien Web' },
    }),
    201,
  )
  projectId = (
    await json<{ id: string }>(
      call('/api/projects', {
        method: 'POST',
        cookie: owner.cookie,
        body: {
          name: 'Railing tangga pabrik',
          customerId: customer.id,
          location: 'Cikarang',
          contractValue: '40.000.000',
          taxMode: 'none',
          terms: [{ label: 'Pelunasan', percent: '100' }],
        },
      }),
      201,
    )
  ).id
})

afterAll(async () => {
  await cleanup()
  await admin.$client.end()
})

describe('website editor', () => {
  it('starts from a draft made from the company settings', async () => {
    const site = await getSite()
    expect(site).toMatchObject({ saved: false, published: false, addonActive: true })
    expect(site.slug).toMatch(/^website-owner-teknik/)
    expect(site.content.services.length).toBeGreaterThan(0)
    slug = `bengkel-${Math.random().toString(36).slice(2, 8)}`
  })

  it('is for owners and admins only', async () => {
    expect((await call('/api/website', { cookie: estimator })).status).toBe(403)
    expect((await save({}, estimator)).status).toBe(403)
  })

  it('lists projects and their customers to pick from', async () => {
    const sources = await json<{
      projects: { id: string; name: string; customerName: string; photoIds: string[] }[]
      stats: { finishedProjects: number }
    }>(call('/api/website/sources', { cookie: owner.cookie }))
    expect(sources.projects).toContainEqual(
      expect.objectContaining({
        id: projectId,
        name: 'Railing tangga pabrik',
        customerName: 'PT Klien Web',
      }),
    )
    expect(sources.stats.finishedProjects).toBe(0)
  })

  it('refuses a receipt as a website photo, and an unknown project', async () => {
    const { content } = await getSite()
    expect((await save({ ...content, heroPhotoId: receiptId })).status).toBe(422)
    const project = {
      projectId: '00000000-0000-4000-8000-000000000000',
      title: 'X',
      description: '',
      category: '',
      year: '',
      client: '',
      location: '',
      scope: '',
      material: '',
      photoIds: [],
    }
    expect((await save({ ...content, projects: [project] })).status).toBe(422)
    expect((await save({ ...content, headline: '' })).status).toBe(400)
    expect((await save({ ...content }, owner.cookie, 'Bad Slug')).status).toBe(400)
  })

  it('saves the content; another tenant cannot take the address', async () => {
    const { content } = await getSite()
    const saved = await json<Site>(
      save({
        ...content,
        heroPhotoId: heroId,
        heroCaption: 'Railing tangga',
        whatsapp: '0812-3456-7890',
        clients: ['PT Klien Web'],
        projects: [
          {
            projectId,
            title: 'Railing tangga pabrik',
            description: 'Railing SUS 304 empat lantai.',
            category: 'Industri',
            year: '2026',
            client: 'PT Klien Web',
            location: 'Cikarang',
            scope: '',
            material: '',
            photoIds: [heroId],
          },
        ],
        faq: [{ question: 'Aman?', answer: '<script>alert(1)</script> & lainnya' }],
      }),
    )
    expect(saved).toMatchObject({ saved: true, slug, published: false })
    const taken = await json<{ message: string }>(save(content, other), 422)
    expect(taken.message).toMatch(/sudah dipakai/)
  })
})

describe('public site', () => {
  it('stays hidden until published, except for members', async () => {
    expect((await visit(`/w/${slug}`)).status).toBe(404)
    const preview = await visit(`/w/${slug}`, { cookie: owner.cookie })
    expect(preview.status).toBe(200)
    const html = await preview.text()
    expect(html).toContain('Pratinjau · belum diterbitkan')
    expect(html).toContain('noindex')
    // A member of another tenant is a visitor here.
    expect((await visit(`/w/${slug}`, { cookie: other })).status).toBe(404)
  })

  it('renders the published site from the content, escaped', async () => {
    await json(
      call('/api/website/publish', {
        method: 'POST',
        cookie: owner.cookie,
        body: { published: true },
      }),
    )
    const res = await visit(`/w/${slug}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/text\/html/)
    const html = await res.text()
    expect(html).toContain('website-owner Teknik')
    expect(html).toContain(`/w/${slug}/f/${heroId}`)
    expect(html).toContain('https://wa.me/6281234567890')
    expect(html).toContain('Railing tangga pabrik')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; lainnya')
    expect(html).not.toContain('<script>alert(1)')
    expect(html).not.toContain('class="preview-bar"')
    const script = html.match(/src="(\/w\/_\/site\.[0-9a-f]{10}\.js)"/)?.[1]
    expect(script).toBeTruthy()
    const js = await visit(script ?? '')
    expect(js.status).toBe(200)
    expect(js.headers.get('cache-control')).toContain('immutable')
    expect((await visit('/w/tidak-ada-situs')).status).toBe(404)
  })

  it('serves only the files the site shows, with byte ranges', async () => {
    const img = await visit(`/w/${slug}/f/${heroId}`)
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect(img.headers.get('cache-control')).toContain('public')
    const part = await visit(`/w/${slug}/f/${heroId}`, { headers: { range: 'bytes=0-3' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes 0-3/${png.length}`)
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(png.slice(0, 4))
    expect((await visit(`/w/${slug}/f/${receiptId}`)).status).toBe(404)
  })

  it('is the home page when HOME_SITE names the company', async () => {
    const canonical = (url: string) => `<link rel="canonical" href="${url}">`
    // Without HOME_SITE, `/` is the app (served from the SPA build in production, so 404 here).
    expect((await visit('/')).status).toBe(404)
    expect(await (await visit(`/w/${slug}`)).text()).toContain(canonical(`${origin}/w/${slug}`))
    expect((await getSite()).home).toBe(false)

    const [org] = await admin
      .select({ slug: schema.organization.slug })
      .from(schema.organization)
      .where(eq(schema.organization.id, owner.orgId))
    env.HOME_SITE = org?.slug
    const publish = (published: boolean) =>
      json(
        call('/api/website/publish', { method: 'POST', cookie: owner.cookie, body: { published } }),
      )
    try {
      const res = await visit('/')
      expect(res.status).toBe(200)
      expect(res.headers.get('cache-control')).toBe('public, max-age=60')
      const html = await res.text()
      expect(html).toContain('website-owner Teknik')
      expect(html).toContain(canonical(`${origin}/`))
      expect(html).toContain(`/w/${slug}/f/${heroId}`)
      expect(html).toContain('href="/dashboard"')
      // Its own address sends visitors to the home page.
      const moved = await visit(`/w/${slug}`)
      expect(moved.status).toBe(301)
      expect(moved.headers.get('location')).toBe('/')
      expect((await getSite()).home).toBe(true)
      // Signed-in people see the website too; the app's home is /dashboard.
      expect((await visit('/', { cookie: owner.cookie })).status).toBe(200)
      expect((await visit('/', { cookie: other })).status).toBe(200)
      // A hidden site leaves `/` to the app.
      await publish(false)
      expect((await visit('/')).status).toBe(404)
    } finally {
      env.HOME_SITE = undefined
      await publish(true)
    }
  })

  it('turns the quote form into a lead and a notification', async () => {
    const res = await sendLead({
      jobs: ['Railing & handrail'],
      size: '24 m',
      location: 'Karawang',
      when: 'Secepatnya',
      name: 'Budi',
      company: 'PT Maju',
      phone: '0813-1111-2222',
    })
    expect(res.status).toBe(201)
    const leads = await json<{
      rows: { name: string; source: string; jobType: string | null; id: string }[]
    }>(call('/api/leads?view=all', { cookie: owner.cookie }))
    const lead = leads.rows.find((l) => l.name === 'Budi')
    expect(lead).toMatchObject({ source: 'website', jobType: 'Railing & handrail' })
    const bell = await json<{ items: { kind: string; leadId: string | null }[] }>(
      call('/api/notifications', { cookie: owner.cookie }),
    )
    expect(bell.items).toContainEqual(
      expect.objectContaining({ kind: 'lead_received', leadId: lead?.id }),
    )
  })

  it('keeps a resent request once, and takes every service plus "Lainnya"', async () => {
    const count = async () =>
      (await json<{ rows: unknown[] }>(call('/api/leads?view=all', { cookie: owner.cookie }))).rows
        .length
    const before = await count()
    const body = { jobs: [], name: 'Sari', phone: '+62 812-3456-7890', rid: 'form-1' }
    expect((await sendLead(body, '198.51.100.20')).status).toBe(201)
    expect((await sendLead(body, '198.51.100.20')).status).toBe(201)
    expect(await count()).toBe(before + 1)
    expect((await sendLead({ ...body, rid: 'form-2' }, '198.51.100.20')).status).toBe(201)
    expect(await count()).toBe(before + 2)
    const nine = Array.from({ length: 8 }, (_, i) => `Layanan ${i + 1}`).concat('Lainnya')
    const res = await sendLead(
      { jobs: nine, name: 'Dewi', phone: '0812 3456 7890' },
      '198.51.100.21',
    )
    expect(res.status).toBe(201)
  })

  it('ignores bots, checks the input and limits floods', async () => {
    const count = async () =>
      (await json<{ rows: unknown[] }>(call('/api/leads?view=all', { cookie: owner.cookie }))).rows
        .length
    const before = await count()
    expect((await sendLead({ jobs: [], name: 'Bot', phone: '0811111111', hp: 'x' })).status).toBe(
      201,
    )
    expect((await sendLead({ jobs: [], name: '', phone: '0811111111' })).status).toBe(400)
    expect((await sendLead({ jobs: [], name: 'A', phone: 'bukan nomor' })).status).toBe(400)
    // Separators alone, or too few digits, aren't a number; the field is named for the form.
    for (const phone of ['------', '123', '0812 3456 7890 1234 5']) {
      const res = await sendLead({ jobs: [], name: 'A', phone })
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ field: 'phone' })
    }
    expect(await count()).toBe(before)
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) {
      statuses.push(
        (await sendLead({ jobs: [], name: `Flood ${i}`, phone: '0811111111' }, '198.51.100.9'))
          .status,
      )
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429])
  })
})

describe('website add-on', () => {
  it('goes offline without the add-on and comes back when it is paid', async () => {
    await paidPeriod([])
    const site = await getSite()
    expect(site.addonActive).toBe(false)
    expect((await visit(`/w/${slug}`)).status).toBe(404)
    expect((await visit(`/w/${slug}/f/${heroId}`)).status).toBe(404)
    // Members still see a preview that says why.
    expect(await (await visit(`/w/${slug}`, { cookie: owner.cookie })).text()).toContain(
      'add-on Website belum aktif',
    )
    expect((await save(site.content)).status).toBe(402)
    const publish = (published: boolean) =>
      call('/api/website/publish', { method: 'POST', cookie: owner.cookie, body: { published } })
    expect((await publish(true)).status).toBe(402)

    await paidPeriod(['website'])
    expect((await getSite()).addonActive).toBe(true)
    expect((await visit(`/w/${slug}`)).status).toBe(200)
    // Taking it offline is always allowed.
    await paidPeriod([])
    expect((await publish(false)).status).toBe(200)
  })

  it('is billed with the plan when chosen at checkout', async () => {
    const invoice = await json<{ addons: string[]; subtotal: string }>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: other,
        body: { plan: 'pro', cycle: 'monthly', addons: ['website'] },
      }),
      201,
    )
    expect(invoice).toMatchObject({ addons: ['website'], subtotal: '848000.00' })
    const billing = await json<{ subscription: { addons: string[] } }>(
      call('/api/billing', { cookie: other }),
    )
    expect(billing.subscription.addons).toEqual(['website'])
    const bad = await call('/api/billing/checkout', {
      method: 'POST',
      cookie: other,
      body: { plan: 'pro', cycle: 'monthly', addons: ['ai'] },
    })
    expect(bad.status).toBe(400)
  })

  it('accepts MP4 clips only for the website', async () => {
    const mp4 = new Uint8Array(32)
    mp4.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])
    const clip = await json<{ contentType: string }>(
      upload(other, { bytes: mp4, name: 'clip.mp4' }, 'website'),
      201,
    )
    expect(clip.contentType).toBe('video/mp4')
    expect((await upload(other, { bytes: mp4, name: 'clip.mp4' }, 'attachment')).status).toBe(422)
  })
})
