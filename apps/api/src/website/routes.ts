import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  loadSubscription,
  publicWebsite,
  resolveWebsite,
  submitWebsiteLead,
  websiteFile,
} from '@fabrikasi/core'
import { websiteLeadInput, websiteSlug } from '@fabrikasi/core/website'
import { withTenant } from '@fabrikasi/db'
import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { db } from '../db'
import { env } from '../env'
import { isMemberRequest } from '../middleware/tenant'
import { fileResponse } from '../routes/files'
import { storage } from '../storage'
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
async function lookup(c: Context, rawSlug: string) {
  const parsed = websiteSlug.safeParse(rawSlug)
  if (!parsed.success || parsed.data !== rawSlug) return null
  const site = await resolveWebsite(db, rawSlug)
  if (!site) return null
  const { state } = await withTenant(db, site.tenantId, (tx) => loadSubscription(tx, site.tenantId))
  const addon = state.addons.includes('website')
  const live = site.published && addon
  // Members can open their own site before it is live, to check it.
  if (!live && !(await isMemberRequest(c.req.raw.headers, site.tenantId))) return null
  const previewNote = live
    ? null
    : !addon
      ? 'Pratinjau · add-on Website belum aktif'
      : 'Pratinjau · belum diterbitkan'
  return { tenantId: site.tenantId, live, previewNote }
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
    const data = await withTenant(db, site.tenantId, publicWebsite)
    const page = renderSite(
      { slug, content: data.content, company: data.company, stats: data.stats, files: data.files },
      { origin, css, jsHref, previewNote: site.previewNote, year: new Date().getFullYear() },
    )
    return c.html(page, 200, {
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
        const message = result.error.issues[0]?.message ?? 'Isian tidak valid'
        return c.json({ error: 'invalid_input' as const, message }, 400)
      }
    }),
    async (c) => {
      const { slug } = c.req.valid('param')
      const site = await lookup(c, slug)
      if (!site) return c.json({ error: 'not_found', message: 'Website tidak ditemukan' }, 404)
      const input = c.req.valid('json')
      // A bot filled the hidden field: pretend it worked, keep nothing.
      if (input.hp) return c.json({ ok: true }, 201)
      if (tooManyLeads(`${site.tenantId}:${visitorIp(c)}`)) {
        return c.json(
          { error: 'rate_limited', message: 'Terlalu banyak permintaan. Coba lagi nanti.' },
          429,
        )
      }
      await withTenant(db, site.tenantId, (tx) => submitWebsiteLead(tx, site.tenantId, input), {
        id: '',
        name: 'Website (pengunjung)',
      })
      return c.json({ ok: true }, 201)
    },
  )
