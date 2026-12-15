import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  getWebsite,
  loadSubscription,
  publicWebsite,
  resolveWebsite,
  submitWebsiteLead,
  websiteFile,
} from '@fabrikasi/core'
import { websiteLeadInput, websiteSlug } from '@fabrikasi/core/website'
import { withTenant } from '@fabrikasi/db'
import { zValidator } from '@hono/zod-validator'
import { type Context, Hono, type Next } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { db } from '../db'
import { env } from '../env'
import { isMemberRequest } from '../middleware/tenant'
import { fileResponse } from '../routes/files'
import { storage } from '../storage'
import { homeTenantId } from './home'
import { renderSite } from './render'

const asset = (name: string) =>
  readFileSync(new URL(`../../assets/website/${name}`, import.meta.url), 'utf8')
const css = asset('site.css')
const js = asset('site.js')
const jsHref = `/w/_/site.${createHash('sha256').update(js).digest('hex').slice(0, 10)}.js`
const origin = new URL(env.BETTER_AUTH_URL).origin

const notFound = (c: Context) =>
  c.html(
    `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Website tidak ditemukan</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui,sans-serif;background:#06102C;color:#C9D3E8;text-align:center;padding:24px"><div><h1 style="color:#fff;font-size:28px;margin:0 0 8px">Website tidak ditemukan</h1><p style="margin:0">Alamatnya salah, atau website ini sedang tidak aktif.</p></div></body></html>`,
    404,
  )

/**
 * Whether visitors may see the site: published, and the Website add-on paid
 * (the trial includes it; a lapsed or suspended tenant has no add-ons).
 */
async function siteState(tenantId: string, published: boolean) {
  const { state } = await withTenant(db, tenantId, (tx) => loadSubscription(tx, tenantId))
  const addon = state.addons.includes('website')
  return { addon, live: published && addon }
}

async function lookup(c: Context, rawSlug: string) {
  const parsed = websiteSlug.safeParse(rawSlug)
  if (!parsed.success || parsed.data !== rawSlug) return null
  const site = await resolveWebsite(db, rawSlug)
  if (!site) return null
  const { addon, live } = await siteState(site.tenantId, site.published)
  // Members can open their own site before it is live, to check it.
  if (!live && !(await isMemberRequest(c.req.raw.headers, site.tenantId))) return null
  const previewNote = live
    ? null
    : !addon
      ? 'Pratinjau · add-on Website belum aktif'
      : 'Pratinjau · belum diterbitkan'
  return { tenantId: site.tenantId, live, previewNote }
}

async function page(slug: string, tenantId: string, previewNote: string | null, home: boolean) {
  const data = await withTenant(db, tenantId, publicWebsite)
  return renderSite(
    { slug, content: data.content, company: data.company, stats: data.stats, files: data.files },
    { origin, css, jsHref, previewNote, home, year: new Date().getFullYear() },
  )
}

/**
 * `/` on a server with `HOME_SITE`: that company's live website, for everyone (the app's
 * home is /dashboard). While the site isn't live, `/` falls through to the app.
 */
export async function homePage(c: Context, next: Next) {
  if (!env.HOME_SITE) return next()
  const tenantId = await homeTenantId()
  const saved = tenantId ? await withTenant(db, tenantId, getWebsite) : null
  if (!tenantId || !saved?.saved) return next()
  if (!(await siteState(tenantId, saved.published)).live) return next()
  return c.html(await page(saved.slug, tenantId, null, true), 200, {
    'cache-control': 'public, max-age=60',
  })
}

/** Quote requests per visitor and site: a few per ten minutes is plenty for a person. */
const LEAD_WINDOW_MS = 10 * 60 * 1000
const LEADS_PER_WINDOW = 5
const recentLeads = new Map<string, number[]>()
function tooManyLeads(key: string, now = Date.now()) {
  const recent = (recentLeads.get(key) ?? []).filter((t) => now - t < LEAD_WINDOW_MS)
  if (recent.length >= LEADS_PER_WINDOW) {
    recentLeads.set(key, recent)
    return true
  }
  recent.push(now)
  recentLeads.set(key, recent)
  if (recentLeads.size > 10_000) recentLeads.clear()
  return false
}
/** Requests already kept, by tenant and form id: a resend answers OK without a second lead. */
const keptRequests = new Map<string, number>()
const KEPT_MS = 24 * 60 * 60 * 1000
const wasKept = (key: string, now = Date.now()) =>
  now - (keptRequests.get(key) ?? -KEPT_MS) < KEPT_MS
/** Marks the request as kept; true when it already was. */
function alreadyKept(key: string, now = Date.now()) {
  if (wasKept(key, now)) return true
  if (keptRequests.size > 10_000) {
    for (const [k, t] of keptRequests) if (now - t >= KEPT_MS) keptRequests.delete(k)
    if (keptRequests.size > 10_000) keptRequests.clear()
  }
  keptRequests.set(key, now)
  return false
}
const visitorIp = (c: Context) =>
  c.req.header('cf-connecting-ip') ??
  c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
  'local'

const slugParam = zValidator('param', z.object({ slug: z.string().max(64) }))

/** Tenants' public company websites at `/w/{slug}`, rendered on the server for search engines. */
export const sites = new Hono()
  .get('/_/:file', (c) => {
    if (!/^site\.[0-9a-f]{10}\.js$/.test(c.req.param('file'))) return c.notFound()
    return c.body(js, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'public, max-age=31536000, immutable',
    })
  })
  .get('/:slug', slugParam, async (c) => {
    const { slug } = c.req.valid('param')
    const site = await lookup(c, slug)
    if (!site) return notFound(c)
    const home = site.tenantId === (await homeTenantId())
    // The home company's live site has one address: the domain itself.
    if (home && site.live) return c.redirect('/', 301)
    return c.html(await page(slug, site.tenantId, site.previewNote, home), 200, {
      'cache-control': site.live ? 'public, max-age=60' : 'private, no-store',
    })
  })
  .get(
    '/:slug/f/:id',
    zValidator('param', z.object({ slug: z.string().max(64), id: z.uuid() })),
    async (c) => {
      const { slug, id } = c.req.valid('param')
      const site = await lookup(c, slug)
      const file = site ? await withTenant(db, site.tenantId, (tx) => websiteFile(tx, id)) : null
      const body = file ? await storage.get(file.storageKey) : null
      if (!site || !file || !body) return c.json({ error: 'not_found' }, 404)
      return fileResponse(file, body, site.live ? 'public' : 'private', c.req.header('range'))
    },
  )
  .post(
    '/:slug/lead',
    bodyLimit({
      maxSize: 16 * 1024,
      onError: (c) => c.json({ error: 'too_large', message: 'Isian terlalu panjang' }, 413),
    }),
    slugParam,
    zValidator('json', websiteLeadInput, (result, c) => {
      if (!result.success) {
        const issue = result.error.issues[0]
        const field = typeof issue?.path[0] === 'string' ? issue.path[0] : undefined
        return c.json(
          {
            error: 'invalid_input' as const,
            message: issue?.message ?? 'Isian tidak valid',
            field,
          },
          400,
        )
      }
    }),
    async (c) => {
      const { slug } = c.req.valid('param')
      const site = await lookup(c, slug)
      if (!site) return c.json({ error: 'not_found', message: 'Website tidak ditemukan' }, 404)
      const input = c.req.valid('json')
      // A bot filled the hidden field: pretend it worked, keep nothing.
      if (input.hp) return c.json({ ok: true }, 201)
      const kept = input.rid ? `${site.tenantId}:${input.rid}` : null
      if (kept && wasKept(kept)) return c.json({ ok: true }, 201)
      if (tooManyLeads(`${site.tenantId}:${visitorIp(c)}`)) {
        return c.json(
          { error: 'rate_limited', message: 'Terlalu banyak permintaan. Coba lagi nanti.' },
          429,
        )
      }
      if (kept && alreadyKept(kept)) return c.json({ ok: true }, 201)
      try {
        await withTenant(db, site.tenantId, (tx) => submitWebsiteLead(tx, site.tenantId, input), {
          id: '',
          name: 'Website (pengunjung)',
        })
      } catch (err) {
        if (kept) keptRequests.delete(kept)
        throw err
      }
      return c.json({ ok: true }, 201)
    },
  )
