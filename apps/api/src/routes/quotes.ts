import {
  createQuote,
  createQuoteLink,
  currentOrganization,
  getQuote,
  getTenantSettings,
  listQuotes,
  quoteDefaults,
  quoteEmailInput,
  quoteForEmail,
  quoteInput,
  quoteItemHistory,
  quoteItemHistoryQuery,
  quoteLinkInput,
  quoteListQuery,
  quoteTransitionInput,
  recordQuoteEmail,
  releaseEmailSend,
  reserveEmailSend,
  reviseQuote,
  transitionQuote,
  updateQuote,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { emailEnabled, sendEmail } from '../email'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import { pdfFilename, pdfResponse, quoteFile } from '../pdf'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const view = requirePermission('quotes.view')
const edit = requirePermission('quotes.edit')

export const quotes = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, zValidator('query', quoteListQuery), async (c) =>
    c.json(await listQuotes(c.var.tx, c.req.valid('query'))),
  )
  .get('/defaults', edit, async (c) => c.json(await quoteDefaults(c.var.tx)))
  // Earlier lines matching some words, with their prices.
  .get('/items', view, zValidator('query', quoteItemHistoryQuery), async (c) =>
    c.json(await quoteItemHistory(c.var.tx, c.req.valid('query').q)),
  )
  .get('/:id/pdf', view, idParam, async (c) =>
    pdfResponse(await quoteFile(c.var.tx, c.req.valid('param').id)),
  )
  .get('/:id', view, idParam, async (c) => {
    const quote = await getQuote(c.var.tx, c.req.valid('param').id)
    // The link's token lets anyone accept or reject as the customer, so only those who
    // may change quotes get it. Others still see whether the customer opened it.
    const canShare = allowed(c, 'quotes.edit')
    return c.json({
      ...quote,
      link: quote.link && {
        ...quote.link,
        token: canShare ? quote.link.token : (null as string | null),
      },
    })
  })
  .post(
    '/',
    edit,
    zValidator('json', quoteInput),
    // The lead this quote answers, when it was made from one.
    zValidator('query', z.object({ lead: z.uuid().optional() })),
    async (c) =>
      c.json(
        await createQuote(c.var.tx, c.req.valid('json'), {
          userId: c.var.user.id,
          leadId: c.req.valid('query').lead,
          actorName: c.var.user.name,
        }),
        201,
      ),
  )
  .put('/:id', edit, idParam, zValidator('json', quoteInput), async (c) =>
    c.json(await updateQuote(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .post('/:id/transition', edit, idParam, zValidator('json', quoteTransitionInput), async (c) =>
    c.json(
      await transitionQuote(c.var.tx, c.req.valid('param').id, c.req.valid('json').action, {
        userId: c.var.user.id,
        name: c.var.user.name,
      }),
    ),
  )
  .post('/:id/link', edit, idParam, zValidator('json', quoteLinkInput), async (c) =>
    c.json(
      await createQuoteLink(c.var.tx, c.req.valid('param').id, {
        userId: c.var.user.id,
        reset: c.req.valid('json').reset,
      }),
    ),
  )
  .post('/:id/email', edit, idParam, zValidator('json', quoteEmailInput), async (c) => {
    if (!emailEnabled()) {
      return c.json(
        { error: 'email_disabled' as const, message: 'Pengiriman email belum diaktifkan' },
        503,
      )
    }
    const { id } = c.req.valid('param')
    const input = c.req.valid('json')
    const quote = await quoteForEmail(c.var.tx, id)
    const settings = await getTenantSettings(c.var.tx)
    const company = await currentOrganization(c.var.tx)
    const pdf = input.attachPdf ? await quoteFile(c.var.tx, id) : null
    // Counted before sending; refused with when it can go out once a limit is reached.
    const reservation = await reserveEmailSend(c.var.tx, {
      userId: c.var.user.id,
      recipients: input.to.length + input.cc.length,
    })
    try {
      await sendEmail({
        to: input.to,
        cc: input.cc,
        subject: input.subject,
        text: input.message,
        fromName: company.name,
        // Replies reach the business, not the platform's no-reply address.
        replyTo: settings.companyEmail || c.var.user.email,
        attachments: pdf ? [{ filename: pdfFilename(pdf), content: pdf.bytes }] : [],
      })
    } catch (error) {
      console.error('[email] quote', quote.number, error)
      await releaseEmailSend(c.var.tx, reservation)
      return c.json(
        { error: 'email_failed' as const, message: 'Email gagal dikirim. Coba lagi sebentar.' },
        502,
      )
    }
    return c.json(await recordQuoteEmail(c.var.tx, id, input))
  })
  .post('/:id/revise', edit, idParam, async (c) =>
    c.json(await reviseQuote(c.var.tx, c.req.valid('param').id, { userId: c.var.user.id }), 201),
  )
