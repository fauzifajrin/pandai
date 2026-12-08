import {
  createQuote,
  createQuoteLink,
  getQuote,
  listQuotes,
  quoteDefaults,
  quoteInput,
  quoteLinkInput,
  quoteListQuery,
  quoteTransitionInput,
  reviseQuote,
  transitionQuote,
  updateQuote,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))

export const quotes = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', zValidator('query', quoteListQuery), async (c) =>
    c.json(await listQuotes(c.var.tx, c.req.valid('query'))),
  )
  .get('/defaults', async (c) => c.json(await quoteDefaults(c.var.tx)))
  .get('/:id', idParam, async (c) => c.json(await getQuote(c.var.tx, c.req.valid('param').id)))
  .post('/', zValidator('json', quoteInput), async (c) =>
    c.json(await createQuote(c.var.tx, c.req.valid('json'), { userId: c.var.user.id }), 201),
  )
  .put('/:id', idParam, zValidator('json', quoteInput), async (c) =>
    c.json(await updateQuote(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .post('/:id/transition', idParam, zValidator('json', quoteTransitionInput), async (c) =>
    c.json(
      await transitionQuote(c.var.tx, c.req.valid('param').id, c.req.valid('json').action, {
        userId: c.var.user.id,
        name: c.var.user.name,
      }),
    ),
  )
  .post('/:id/link', idParam, zValidator('json', quoteLinkInput), async (c) =>
    c.json(
      await createQuoteLink(c.var.tx, c.req.valid('param').id, {
        userId: c.var.user.id,
        reset: c.req.valid('json').reset,
      }),
    ),
  )
  .post('/:id/revise', idParam, async (c) =>
    c.json(await reviseQuote(c.var.tx, c.req.valid('param').id, { userId: c.var.user.id }), 201),
  )
