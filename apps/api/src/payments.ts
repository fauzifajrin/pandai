// Payment gateway for subscription invoices. One payment link per invoice
// (virtual account, QRIS, e-wallet, card), confirmed by the gateway's webhook.
// Xendit when its keys are set; otherwise invoices are paid by bank transfer
// and confirmed by a platform admin.
import { timingSafeEqual } from 'node:crypto'
import { env } from './env'

export interface PaymentLink {
  gateway: string
  gatewayId: string
  url: string
  expiresAt: Date
}

export interface GatewayPayment {
  status: 'pending' | 'paid' | 'expired'
  /** What we sent as the external id: `{tenantId}:{invoiceId}`. */
  externalId: string
  paidAt: Date | null
  /** E.g. "BANK_TRANSFER BCA", for the invoice's "paid via". */
  method: string | null
}

export interface PaymentGateway {
  name: string
  createLink(input: {
    externalId: string
    amount: number
    description: string
    payerEmail: string
    successUrl: string
    failureUrl: string
  }): Promise<PaymentLink>
  fetchPayment(gatewayId: string): Promise<GatewayPayment>
  expireLink(gatewayId: string): Promise<void>
  /** The gateway's id for the payment a genuine webhook is about, or null when it isn't genuine. */
  webhookPaymentId(headers: Headers, body: unknown): string | null
}

/** How long a payment link stays open. */
const LINK_DAYS = 14

function sameSecret(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Xendit Invoice API: https://docs.xendit.co/apidocs/create-invoice */
export function xendit(secretKey: string, callbackToken: string): PaymentGateway {
  const base = 'https://api.xendit.co'
  const headers = {
    authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
    'content-type': 'application/json',
  }
  const call = async <T>(path: string, init?: RequestInit) => {
    const res = await fetch(`${base}${path}`, { ...init, headers })
    if (!res.ok) throw new Error(`Xendit ${path}: ${res.status} ${await res.text()}`)
    return (await res.json()) as T
  }
  type XenditInvoice = {
    id: string
    external_id: string
    status: 'PENDING' | 'PAID' | 'SETTLED' | 'EXPIRED'
    invoice_url: string
    expiry_date: string
    paid_at?: string
    payment_method?: string
    payment_channel?: string
  }
  return {
    name: 'xendit',
    async createLink(input) {
      const invoice = await call<XenditInvoice>('/v2/invoices', {
        method: 'POST',
        body: JSON.stringify({
          external_id: input.externalId,
          amount: input.amount,
          description: input.description,
          payer_email: input.payerEmail,
          currency: 'IDR',
          invoice_duration: LINK_DAYS * 24 * 60 * 60,
          success_redirect_url: input.successUrl,
          failure_redirect_url: input.failureUrl,
        }),
      })
      return {
        gateway: 'xendit',
        gatewayId: invoice.id,
        url: invoice.invoice_url,
        expiresAt: new Date(invoice.expiry_date),
      }
    },
    async fetchPayment(id) {
      const invoice = await call<XenditInvoice>(`/v2/invoices/${encodeURIComponent(id)}`)
      const paid = invoice.status === 'PAID' || invoice.status === 'SETTLED'
      return {
        status: paid ? 'paid' : invoice.status === 'EXPIRED' ? 'expired' : 'pending',
        externalId: invoice.external_id,
        paidAt: invoice.paid_at ? new Date(invoice.paid_at) : null,
        method: [invoice.payment_method, invoice.payment_channel].filter(Boolean).join(' ') || null,
      }
    },
    async expireLink(id) {
      await call(`/invoices/${encodeURIComponent(id)}/expire!`, { method: 'POST' })
    },
    webhookPaymentId(headers, body) {
      const token = headers.get('x-callback-token') ?? ''
      if (!sameSecret(token, callbackToken)) return null
      const id = (body as { id?: unknown } | null)?.id
      return typeof id === 'string' ? id : null
    },
  }
}

let gateway: PaymentGateway | null =
  env.XENDIT_SECRET_KEY && env.XENDIT_CALLBACK_TOKEN
    ? xendit(env.XENDIT_SECRET_KEY, env.XENDIT_CALLBACK_TOKEN)
    : null

export const paymentGateway = () => gateway

/** Tests swap in a fake gateway. */
export function setPaymentGateway(next: PaymentGateway | null) {
  gateway = next
}

/** Closes payment links of invoices that were replaced. A failure only leaves a link open. */
export async function expireLinks(links: { gateway: string | null; gatewayId: string | null }[]) {
  const g = gateway
  if (!g) return
  for (const link of links) {
    if (link.gateway !== g.name || !link.gatewayId) continue
    await g.expireLink(link.gatewayId).catch((err) => console.error('[billing] expire link', err))
  }
}
