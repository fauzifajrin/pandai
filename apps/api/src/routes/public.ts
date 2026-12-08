import {
  decideQuote,
  getPublicQuote,
  publicLogo,
  quoteDecisionInput,
  resolveQuoteLink,
} from '@fabrikasi/core'
import { withTenant } from '@fabrikasi/db'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { db } from '../db'
import { isMemberRequest } from '../middleware/tenant'
import { pdfResponse, publicQuoteFile } from '../pdf'
import { storage } from '../storage'
import { fileResponse } from './files'

const tokenParam = zValidator('param', z.object({ token: z.string().max(128) }))

/**
 * A quote's public link, opened by the customer without an account. The token
 * is the secret: it picks the tenant, and everything after runs under its RLS.
 */
export const publicQuotes = new Hono()
  .get('/:token', tokenParam, async (c) => {
    const link = await resolveQuoteLink(db, c.req.valid('param').token)
    if (!link) return c.json({ state: 'invalid' as const })
    // Staff checking the link must not count as the customer opening it.
    const recordView = !(await isMemberRequest(c.req.raw.headers, link.tenantId))
    return c.json(
      await withTenant(db, link.tenantId, (tx) =>
        getPublicQuote(tx, link.baseNumber, { recordView }),
      ),
    )
  })
  .get('/:token/logo', tokenParam, async (c) => {
    const link = await resolveQuoteLink(db, c.req.valid('param').token)
    const logo = link ? await withTenant(db, link.tenantId, publicLogo) : null
    const body = logo ? await storage.get(logo.storageKey) : null
    if (!logo || !body) return c.json({ error: 'not_found' }, 404)
    // Public, but the URL changes with the token, so caching it is safe.
    return fileResponse(logo, body, 'public')
  })
  .get('/:token/pdf', tokenParam, async (c) => {
    const link = await resolveQuoteLink(db, c.req.valid('param').token)
    const file = link
      ? await withTenant(db, link.tenantId, (tx) => publicQuoteFile(tx, link.baseNumber))
      : null
    if (!file) return c.json({ error: 'not_found', message: 'Penawaran tidak tersedia' }, 404)
    return pdfResponse(file)
  })
  .post('/:token/decision', tokenParam, zValidator('json', quoteDecisionInput), async (c) => {
    const link = await resolveQuoteLink(db, c.req.valid('param').token)
    if (!link) return c.json({ error: 'not_found', message: 'Link tidak berlaku' }, 404)
    return c.json(
      await withTenant(
        db,
        link.tenantId,
        (tx) => decideQuote(tx, link.baseNumber, c.req.valid('json')),
        // Logged under the name the customer typed; they have no account.
        { id: '', name: `${c.req.valid('json').name} (pelanggan)` },
      ),
    )
  })
