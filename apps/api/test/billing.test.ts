import { addDays, todayIn } from '@fabrikasi/core'
import { type AddonKey, subscriptionState } from '@fabrikasi/core/plans'
import { createDb, schema } from '@fabrikasi/db'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runBillingCycle } from '../src/billing-job'
import { type PaymentGateway, setPaymentGateway } from '../src/payments'
import { addMember, call, cleanup, json, signUpWithTenantInfo } from './helpers'

type Invoice = {
  id: string
  number: string
  plan: string
  cycle: string
  periodStart: string
  periodEnd: string
  subtotal: string
  credit: string
  ppn: string
  total: string
  dueDate: string
  status: string
  paidVia: string | null
}
type Overview = {
  subscription: { plan: string; cycle: string; trialEndsOn: string; cancelAtPeriodEnd: boolean }
  state: { phase: string; plan: string; accessEnd: string; readOnly: boolean }
  usage: { users: number; pendingInvites: number; activeProjects: number; storageBytes: number }
  limits: { users: number; activeProjects: number | null }
  openInvoice: Invoice | null
  invoices: Invoice[]
  gateway: string | null
}

const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
const today = todayIn()

/** A gateway that pays whatever it is asked about. */
const links = new Map<string, string>()
const fakeGateway: PaymentGateway = {
  name: 'xendit',
  async createLink(input) {
    const id = `inv_${links.size + 1}`
    links.set(id, input.externalId)
    return {
      gateway: 'xendit',
      gatewayId: id,
      url: `https://pay.example.test/${id}`,
      expiresAt: new Date(Date.now() + 14 * 86_400_000),
    }
  },
  async fetchPayment(id) {
    return { status: 'paid', externalId: links.get(id) ?? '', paidAt: new Date(), method: 'QRIS' }
  },
  async expireLink() {},
  webhookPaymentId(headers, body) {
    if (headers.get('x-callback-token') !== 'test-token') return null
    return (body as { id: string }).id
  },
}

let owner = { cookie: '', orgId: '' }
let customerId = ''

const overview = (cookie = owner.cookie) => json<Overview>(call('/api/billing', { cookie }))
const setSubscription = (values: Partial<typeof schema.subscriptions.$inferInsert>) =>
  admin
    .update(schema.subscriptions)
    .set(values)
    .where(eq(schema.subscriptions.tenantId, owner.orgId))
const pay = async (invoiceId: string) => {
  const { url } = await json<{ url: string }>(
    call(`/api/billing/invoices/${invoiceId}/pay`, { method: 'POST', cookie: owner.cookie }),
  )
  const res = await call('/api/webhooks/xendit', {
    method: 'POST',
    body: { id: url.split('/').pop(), status: 'PAID' },
  })
  // `call` sends no token; the gateway refuses it.
  expect(res.status).toBe(401)
  const { app } = await import('../src/app')
  const ok = await app.request('http://localhost/api/webhooks/xendit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-callback-token': 'test-token' },
    body: JSON.stringify({ id: url.split('/').pop(), status: 'PAID' }),
  })
  expect(ok.status).toBe(200)
}

beforeAll(async () => {
  owner = await signUpWithTenantInfo('billing-owner')
  customerId = (
    await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: owner.cookie, body: { name: 'PT Awal' } }),
      201,
    )
  ).id
})

afterAll(async () => {
  setPaymentGateway(null)
  await cleanup()
  await admin.$client.end()
})

describe('subscription', () => {
  it('starts every new tenant on a 14-day Pro trial', async () => {
    const o = await overview()
    expect(o.state).toMatchObject({ phase: 'trial', plan: 'pro', readOnly: false })
    expect(o.subscription.trialEndsOn).toBe(addDays(today, 14))
    expect(o.usage).toMatchObject({ users: 1, pendingInvites: 0, activeProjects: 0 })
    expect(o.limits.users).toBe(10)
    const me = await json<{ subscription: { phase: string; features: string[] } }>(
      call('/api/me', { cookie: owner.cookie }),
    )
    expect(me.subscription).toMatchObject({
      phase: 'trial',
      features: ['handovers', 'projectProfit'],
    })
  })

  it('bills a plan chosen during the trial from the day the trial ends, with PPN', async () => {
    const starter = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'starter', cycle: 'monthly' },
      }),
      201,
    )
    expect(starter).toMatchObject({
      plan: 'starter',
      periodStart: addDays(today, 15),
      dueDate: addDays(today, 14),
      subtotal: '299000.00',
      ppn: '32890.00',
      total: '331890.00',
      status: 'open',
    })
    expect(starter.number).toMatch(/^FBK-\d{6}-\d{5}$/)
    // Choosing the same again keeps the invoice; another choice replaces it.
    const same = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'starter', cycle: 'monthly' },
      }),
      201,
    )
    expect(same.id).toBe(starter.id)
    const yearly = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'pro', cycle: 'yearly' },
      }),
      201,
    )
    expect(yearly.subtotal).toBe('6990000.00')
    const o = await overview()
    expect(o.openInvoice?.id).toBe(yearly.id)
    expect(o.invoices.map((i) => i.id)).not.toContain(starter.id)
    expect(o.subscription).toMatchObject({ plan: 'pro', cycle: 'yearly' })
  })

  it('pays by bank transfer when no gateway is set up', async () => {
    const o = await overview()
    expect(o.gateway).toBe(null)
    const res = await json<{ url: string | null }>(
      call(`/api/billing/invoices/${o.openInvoice?.id}/pay`, {
        method: 'POST',
        cookie: owner.cookie,
      }),
    )
    expect(res.url).toBe(null)
  })

  it('pays through the gateway link and its webhook', async () => {
    setPaymentGateway(fakeGateway)
    const back = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'starter', cycle: 'monthly' },
      }),
      201,
    )
    const first = await json<{ url: string }>(
      call(`/api/billing/invoices/${back.id}/pay`, { method: 'POST', cookie: owner.cookie }),
    )
    const again = await json<{ url: string }>(
      call(`/api/billing/invoices/${back.id}/pay`, { method: 'POST', cookie: owner.cookie }),
    )
    expect(again.url).toBe(first.url)
    await pay(back.id)
    const o = await overview()
    expect(o.openInvoice).toBe(null)
    expect(o.invoices[0]).toMatchObject({ id: back.id, status: 'paid', paidVia: 'xendit QRIS' })
    // Still the Pro trial until it ends; Starter after that.
    expect(o.state).toMatchObject({ phase: 'trial', plan: 'pro', accessEnd: back.periodEnd })
  })

  it('applies Starter limits once the trial is over', async () => {
    // Move the paid Starter period to cover today.
    await setSubscription({ trialEndsOn: addDays(today, -1) })
    await admin
      .update(schema.subscriptionInvoices)
      .set({ periodStart: addDays(today, -5), periodEnd: addDays(today, 25) })
      .where(eq(schema.subscriptionInvoices.tenantId, owner.orgId))
    const o = await overview()
    expect(o.state).toMatchObject({ phase: 'active', plan: 'starter' })
    expect(o.limits).toMatchObject({ users: 3, activeProjects: 10 })

    // Users: the owner and two invitations fill three seats.
    await addMember(owner.cookie, 'billing-staff', 'finance')
    const second = await call('/api/auth/organization/invite-member', {
      method: 'POST',
      cookie: owner.cookie,
      body: { email: `billing-third-${Date.now()}@example.test`, role: 'viewer' },
    })
    expect(second.status).toBe(200)
    const fourth = await call('/api/auth/organization/invite-member', {
      method: 'POST',
      cookie: owner.cookie,
      body: { email: `billing-fourth-${Date.now()}@example.test`, role: 'viewer' },
    })
    expect(fourth.status).toBe(403)
    expect(((await fourth.json()) as { message: string }).message).toContain('maksimal 3 pengguna')

    // Surat jalan & BAST are a Pro module: lists stay readable, new ones are refused.
    expect((await call('/api/deliveries', { cookie: owner.cookie })).status).toBe(200)
    const delivery = await json<{ message: string }>(
      call('/api/deliveries', { method: 'POST', cookie: owner.cookie, body: {} }),
      402,
    )
    expect(delivery.message).toContain('paket Pro')
    const dash = await json<{ profit: unknown }>(call('/api/dashboard', { cookie: owner.cookie }))
    expect(dash.profit).toBe(null)
  })

  it('stops at ten active projects on Starter', async () => {
    const project = {
      name: 'Pagar',
      customerId,
      contractValue: '1.000.000',
      taxMode: 'none',
      terms: [{ label: 'Lunas', percent: '100' }],
    }
    const first = await json<{ id: string }>(
      call('/api/projects', { method: 'POST', cookie: owner.cookie, body: project }),
      201,
    )
    await admin.execute(sql`
      insert into projects
      select (jsonb_populate_record(p, jsonb_build_object('id', gen_random_uuid(), 'number', p.number || '-' || g))).*
      from projects p, generate_series(1, 9) g where p.id = ${first.id}`)
    const eleventh = await json<{ message: string }>(
      call('/api/projects', { method: 'POST', cookie: owner.cookie, body: project }),
      402,
    )
    expect(eleventh.message).toContain('maksimal 10 proyek aktif')
    // Closing one frees a slot; reopening past the limit is refused.
    await json(
      call(`/api/projects/${first.id}/status`, {
        method: 'POST',
        cookie: owner.cookie,
        body: { status: 'closed' },
      }),
    )
    await json(call('/api/projects', { method: 'POST', cookie: owner.cookie, body: project }), 201)
    await json(
      call(`/api/projects/${first.id}/status`, {
        method: 'POST',
        cookie: owner.cookie,
        body: { status: 'fabrication' },
      }),
      402,
    )
  })

  it('credits the unused days when upgrading mid-period', async () => {
    const up = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'pro', cycle: 'monthly' },
      }),
      201,
    )
    // 26 of the 31 days left: Rp 299.000 × 26/31.
    expect(up).toMatchObject({ periodStart: today, dueDate: today, credit: '250774.00' })
    await pay(up.id)
    const o = await overview()
    expect(o.state).toMatchObject({ phase: 'active', plan: 'pro' })
    expect(o.invoices.find((i) => i.plan === 'starter')?.periodEnd).toBe(addDays(today, -1))
  })

  it('turns read-only after the grace period, keeps reads, payment and export open', async () => {
    await admin
      .delete(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.tenantId, owner.orgId))
    await setSubscription({ trialEndsOn: addDays(today, -8), paidThrough: null })
    const o = await overview()
    expect(o.state).toMatchObject({ phase: 'read_only', readOnly: true })

    const refused = await json<{ error: string }>(
      call('/api/customers', { method: 'POST', cookie: owner.cookie, body: { name: 'PT Baru' } }),
      403,
    )
    expect(refused.error).toBe('read_only')
    await json(call('/api/customers', { cookie: owner.cookie }))

    const data = await json<{ tables: { table: string; rows: Record<string, unknown>[] }[] }>(
      call('/api/billing/export', { cookie: owner.cookie }),
    )
    const tables = Object.fromEntries(data.tables.map((t) => [t.table, t.rows]))
    expect(tables.customers?.map((c) => c.name)).toEqual(['PT Awal'])
    expect(tables.members?.length).toBe(2)
    // Only the tenant's own rows, every table under RLS.
    expect(tables.subscriptions?.length).toBe(1)
    expect(tables.projects?.length).toBe(11)

    // Paying restarts the subscription today.
    const restart = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'pro', cycle: 'monthly' },
      }),
      201,
    )
    expect(restart.periodStart).toBe(today)
    await pay(restart.id)
    expect((await overview()).state.phase).toBe('active')
    await json(
      call('/api/customers', { method: 'POST', cookie: owner.cookie, body: { name: 'PT Baru' } }),
      201,
    )
  })

  it('shuts a suspended tenant except for who it is and its billing', async () => {
    await setSubscription({ suspendedAt: new Date(), suspendReason: 'Tes' })
    const res = await json<{ error: string }>(call('/api/customers', { cookie: owner.cookie }), 403)
    expect(res.error).toBe('suspended')
    await json(call('/api/me', { cookie: owner.cookie }))
    expect((await overview()).state.phase).toBe('suspended')
    await setSubscription({ suspendedAt: null, suspendReason: null })
  })

  it('only the owner manages billing', async () => {
    const finance = await addMember(owner.cookie, 'billing-finance', 'admin').catch(() => null)
    // The Pro plan has room; admins manage settings but not billing.
    expect(finance).not.toBe(null)
    await json(call('/api/billing', { cookie: finance ?? '' }))
    await json(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: finance ?? '',
        body: { plan: 'bisnis', cycle: 'monthly' },
      }),
      403,
    )
  })
})

describe('billing job', () => {
  it('bills a week ahead and reminds once per step', async () => {
    await admin
      .delete(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.tenantId, owner.orgId))
    await setSubscription({
      trialEndsOn: addDays(today, 5),
      paidThrough: null,
      plan: 'pro',
      cycle: 'monthly',
      lastReminder: null,
    })
    const only = { tenantIds: [owner.orgId] }
    expect(await runBillingCycle(today, only)).toBe(1)
    const o = await overview()
    expect(o.openInvoice).toMatchObject({ plan: 'pro', periodStart: addDays(today, 6) })
    expect(await runBillingCycle(today, only)).toBe(0)
    expect(await runBillingCycle(addDays(today, 2), only)).toBe(1)

    type Notes = { items: { kind: string; title: string }[] }
    const notes = await json<Notes>(call('/api/notifications', { cookie: owner.cookie }))
    expect(notes.items.filter((n) => n.kind === 'billing_due').map((n) => n.title)).toEqual([
      expect.stringContaining('Masa coba berakhir'),
      expect.stringContaining('Masa coba berakhir'),
    ])

    // A cancelled subscription gets no invoice, only the read-only notice at the end.
    await json(call('/api/billing/cancel', { method: 'POST', cookie: owner.cookie }))
    expect((await overview()).openInvoice).toBe(null)
    expect(await runBillingCycle(addDays(today, 6), only)).toBe(0)
    expect(await runBillingCycle(addDays(today, 13), only)).toBe(1)
    const after = await json<Notes>(call('/api/notifications', { cookie: owner.cookie }))
    expect(after.items[0]?.kind).toBe('billing_read_only')
    await json(call('/api/billing/resume', { method: 'POST', cookie: owner.cookie }))
    expect((await overview()).subscription.cancelAtPeriodEnd).toBe(false)
  })
})

describe('upgrading with a renewal already paid ahead', () => {
  it('credits the prepaid period and stays on the new plan through it', async () => {
    setPaymentGateway(fakeGateway)
    await admin
      .delete(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.tenantId, owner.orgId))
    await setSubscription({
      trialEndsOn: addDays(today, -60),
      plan: 'starter',
      cycle: 'monthly',
      cancelAtPeriodEnd: false,
      suspendedAt: null,
    })
    // Starter for a 31-day period with 5 days left, and the next one paid ahead.
    const current = { start: addDays(today, -26), end: addDays(today, 4) }
    const ahead = { start: addDays(today, 5), end: addDays(today, 35) }
    const row = (p: { start: string; end: string }, subtotal: string) => ({
      tenantId: owner.orgId,
      plan: 'starter' as const,
      cycle: 'monthly' as const,
      addons: [],
      periodStart: p.start,
      periodEnd: p.end,
      subtotal,
      ppn: '0',
      total: subtotal,
      dueDate: p.start,
      status: 'paid' as const,
      paidAt: new Date(Date.now() - 86_400_000),
      paidVia: 'manual',
    })
    await admin
      .insert(schema.subscriptionInvoices)
      .values([row(current, '310000'), row(ahead, '299000')])
    await setSubscription({ paidThrough: ahead.end })

    const up = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'bisnis', cycle: 'monthly' },
      }),
      201,
    )
    // 5 of 31 days (Rp 50.000) plus the whole period paid ahead (Rp 299.000).
    expect(up).toMatchObject({ periodStart: today, credit: '349000.00' })
    expect(Number(up.total)).toBe(Math.round((1_490_000 - 349_000) * 1.11))
    await pay(up.id)

    const o = await overview()
    expect(o.state).toMatchObject({ phase: 'active', plan: 'bisnis', accessEnd: up.periodEnd })
    const starter = o.invoices.filter((i) => i.plan === 'starter')
    expect(starter.map((i) => [i.periodStart, i.periodEnd])).toEqual(
      expect.arrayContaining([
        [current.start, addDays(today, -1)],
        // Credited: kept as paid, covering no day any more.
        [ahead.start, addDays(ahead.start, -1)],
      ]),
    )
    // Still Bisnis on the days the prepaid Starter period would have covered.
    const stored = await admin
      .select()
      .from(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.tenantId, owner.orgId))
    const facts = {
      trialEndsOn: addDays(today, -60),
      suspended: false,
      paid: stored
        .filter((i) => i.status === 'paid')
        .map((i) => ({ ...i, addons: [] as AddonKey[] })),
    }
    for (const day of [ahead.start, addDays(ahead.start, 15), up.periodEnd]) {
      expect(subscriptionState(facts, day).plan).toBe('bisnis')
    }
  })

  it('pays an upgrade fully covered by credit right away, with the rest as extra days', async () => {
    await admin
      .delete(schema.subscriptionInvoices)
      .where(eq(schema.subscriptionInvoices.tenantId, owner.orgId))
    const end = addDays(today, 365)
    await admin.insert(schema.subscriptionInvoices).values({
      tenantId: owner.orgId,
      plan: 'starter',
      cycle: 'yearly',
      addons: [],
      periodStart: today,
      periodEnd: end,
      subtotal: '2990000',
      ppn: '0',
      total: '2990000',
      dueDate: today,
      status: 'paid',
      paidAt: new Date(Date.now() - 1000),
      paidVia: 'manual',
    })
    const up = await json<Invoice>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'bisnis', cycle: 'monthly' },
      }),
      201,
    )
    expect(up).toMatchObject({ status: 'paid', paidVia: 'kredit', total: '0.00' })
    expect(up.periodEnd > addDays(today, 40)).toBe(true)
    expect((await overview()).state).toMatchObject({ plan: 'bisnis', accessEnd: up.periodEnd })
  })
})
