import { decideQuote, getPublicQuote, quoteDecisionInput, resolveQuoteLink } from '@fabrikasi/core'
import { withTenant } from '@fabrikasi/db'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { db } from '../db'
import { isMemberRequest } from '../middleware/tenant'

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
  .post('/:token/decision', tokenParam, zValidator('json', quoteDecisionInput), async (c) => {
    const link = await resolveQuoteLink(db, c.req.valid('param').token)
    if (!link) return c.json({ error: 'not_found', message: 'Link tidak berlaku' }, 404)
    return c.json(
      await withTenant(db, link.tenantId, (tx) =>
        decideQuote(tx, link.baseNumber, c.req.valid('json')),
      ),
    )
  })
