import {
  billingOverview,
  chooseSubscriptionPlan,
  exportTenantData,
  getSubscriptionInvoice,
  markSubscriptionInvoicePaid,
  savePaymentLink,
  setSubscriptionCancelled,
} from '@fabrikasi/core'
import { addonKeys, billingCycles, cycleLabel, planKeys, plans } from '@fabrikasi/core/plans'
import { withTenant } from '@fabrikasi/db'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { db } from '../db'
import { env } from '../env'
import { requirePermission, requireTenant } from '../middleware/tenant'
import { expireLinks, paymentGateway } from '../payments'
import type { AppEnv } from '../types'

const choice = z.object({
  plan: z.enum(planKeys),
  cycle: z.enum(billingCycles),
  addons: z.array(z.enum(addonKeys)).max(addonKeys.length).default([]),
})
const idParam = zValidator('param', z.object({ id: z.uuid() }))

/** The tenant's subscription: plan, usage, invoices, paying and the data export. */
export const billing = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', async (c) => {
    const overview = await billingOverview(c.var.tx, c.var.tenantId)
    return c.json({
      ...overview,
      gateway: paymentGateway()?.name ?? null,
      transferInfo: paymentGateway() ? null : env.BILLING_TRANSFER_INFO,
    })
  })
  .use(requirePermission('billing.manage'))
  .post('/checkout', zValidator('json', choice), async (c) => {
    const { invoice, voided } = await chooseSubscriptionPlan(
      c.var.tx,
      c.var.tenantId,
      c.req.valid('json'),
    )
    await expireLinks(voided)
    return c.json(invoice, 201)
  })
  .post('/invoices/:id/pay', idParam, async (c) => {
    const invoice = await getSubscriptionInvoice(c.var.tx, c.req.valid('param').id)
    if (invoice.status !== 'open') {
      return c.json(
        { error: 'invalid_state' as const, message: 'Tagihan ini sudah tidak bisa dibayar' },
        409,
      )
    }
    const gateway = paymentGateway()
    if (!gateway) return c.json({ url: null })
    // Reuse a link that stays open for at least another hour.
    if (
      invoice.paymentUrl &&
      invoice.gateway === gateway.name &&
      invoice.paymentExpiresAt &&
      invoice.paymentExpiresAt.getTime() > Date.now() + 60 * 60 * 1000
    ) {
      return c.json({ url: invoice.paymentUrl })
    }
    const back = `${env.BETTER_AUTH_URL}/pengaturan/langganan`
    const link = await gateway.createLink({
      externalId: `${c.var.tenantId}:${invoice.id}`,
      amount: Number(invoice.total),
      description: `Langganan Fabrikasi ${plans[invoice.plan].name} ${cycleLabel[invoice.cycle].toLowerCase()} (${invoice.number})`,
      payerEmail: c.var.user.email,
      successUrl: `${back}?bayar=selesai`,
      failureUrl: back,
    })
    await savePaymentLink(c.var.tx, invoice.id, link)
    return c.json({ url: link.url })
  })
  .post('/cancel', async (c) => {
    const voided = await setSubscriptionCancelled(c.var.tx, c.var.tenantId, true)
    await expireLinks(voided)
    return c.json({ ok: true })
  })
  .post('/resume', async (c) => {
    await setSubscriptionCancelled(c.var.tx, c.var.tenantId, false)
    return c.json({ ok: true })
  })
  .get('/export', async (c) =>
    c.json({
      exportedAt: new Date().toISOString(),
      tables: await exportTenantData(c.var.tx, c.var.tenantId),
    }),
  )

/** Gateway webhooks: no session, the gateway proves itself with its token. */
export const paymentWebhooks = new Hono().post('/xendit', async (c) => {
  const gateway = paymentGateway()
  if (gateway?.name !== 'xendit') return c.json({ error: 'not_found' }, 404)
  const body = await c.req.json().catch(() => null)
  const id = gateway.webhookPaymentId(c.req.raw.headers, body)
  if (!id) return c.json({ error: 'unauthorized' }, 401)
  // Ask the gateway rather than trusting the webhook body.
  const payment = await gateway.fetchPayment(id)
  if (payment.status !== 'paid') return c.json({ ok: true })
  const [tenantId, invoiceId] = payment.externalId.split(':')
  if (!tenantId || !invoiceId || !z.uuid().safeParse(invoiceId).success) {
    return c.json({ ok: true, ignored: 'unknown external id' })
  }
  await withTenant(db, tenantId, (tx) =>
    markSubscriptionInvoicePaid(tx, tenantId, invoiceId, {
      paidVia: ['xendit', payment.method].filter(Boolean).join(' '),
      paidAt: payment.paidAt ?? new Date(),
    }),
  )
  return c.json({ ok: true })
})
