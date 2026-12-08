import { addDays, todayIn } from '@fabrikasi/core'
import { createDb, schema } from '@fabrikasi/db'
import { and, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUp, signUpWithTenantInfo } from './helpers'

type Tenant = {
  id: string
  name: string
  members: number
  ownerEmail: string | null
  trialEndsOn: string
  supportAccessUntil: string | null
  state: { phase: string } | null
}

const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
const app = createDb(process.env.DATABASE_URL ?? '')
const today = todayIn()

let owner = { cookie: '', orgId: '' }
let staff = ''
let stranger = ''

const tenants = (cookie = staff) => json<Tenant[]>(call('/api/platform/tenants', { cookie }))
const mine = async () => (await tenants()).find((t) => t.id === owner.orgId)
const grant = (hours: number) =>
  json<{ supportAccessUntil: string | null }>(
    call('/api/team/support-access', { method: 'PUT', cookie: owner.cookie, body: { hours } }),
  )

beforeAll(async () => {
  owner = await signUpWithTenantInfo('platform-owner')
  const s = await signUp('platform-staff')
  staff = s.cookie
  await admin.insert(schema.platformAdmins).values({ userId: s.userId })
  stranger = (await signUp('platform-stranger')).cookie
})

afterAll(async () => {
  await cleanup()
  await admin.$client.end()
  await app.$client.end()
})

describe('platform admin', () => {
  it('is only for platform admins', async () => {
    expect(
      (await json<{ admin: boolean }>(call('/api/platform/me', { cookie: staff }))).admin,
    ).toBe(true)
    expect(
      (await json<{ admin: boolean }>(call('/api/platform/me', { cookie: stranger }))).admin,
    ).toBe(false)
    await json(call('/api/platform/tenants', { cookie: stranger }), 403)
    await json(call('/api/platform/tenants', { cookie: owner.cookie }), 403)
    // The database function answers nobody else, whatever the app asks.
    const rows = await app.execute(sql`select * from platform_tenants()`)
    expect(rows.rows).toEqual([])
  })

  it('lists every tenant with its subscription', async () => {
    const t = await mine()
    expect(t).toMatchObject({
      name: 'CV platform-owner Teknik',
      members: 1,
      ownerEmail: expect.stringContaining('platform-owner'),
      trialEndsOn: addDays(today, 14),
      supportAccessUntil: null,
      state: { phase: 'trial' },
    })
  })

  it('extends a trial and confirms a bank transfer', async () => {
    await json(
      call(`/api/platform/tenants/${owner.orgId}/trial`, {
        method: 'POST',
        cookie: staff,
        body: { days: 7 },
      }),
    )
    expect((await mine())?.trialEndsOn).toBe(addDays(today, 21))

    const invoice = await json<{ id: string }>(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: owner.cookie,
        body: { plan: 'starter', cycle: 'monthly' },
      }),
      201,
    )
    await json(
      call(`/api/platform/tenants/${owner.orgId}/invoices/${invoice.id}/confirm`, {
        method: 'POST',
        cookie: staff,
      }),
    )
    const detail = await json<{ invoices: { id: string; status: string; paidVia: string }[] }>(
      call(`/api/platform/tenants/${owner.orgId}`, { cookie: staff }),
    )
    expect(detail.invoices[0]).toMatchObject({
      id: invoice.id,
      status: 'paid',
      paidVia: 'transfer',
    })
  })

  it('suspends and reopens a tenant', async () => {
    await json(
      call(`/api/platform/tenants/${owner.orgId}/suspend`, {
        method: 'POST',
        cookie: staff,
        body: { reason: 'Penipuan' },
      }),
    )
    const res = await json<{ error: string }>(call('/api/customers', { cookie: owner.cookie }), 403)
    expect(res.error).toBe('suspended')
    expect((await mine())?.state?.phase).toBe('suspended')
    await json(
      call(`/api/platform/tenants/${owner.orgId}/unsuspend`, { method: 'POST', cookie: staff }),
    )
    await json(call('/api/customers', { cookie: owner.cookie }))
  })
})

describe('support access', () => {
  it('needs the tenant’s permission', async () => {
    const res = await json<{ message: string }>(
      call(`/api/platform/tenants/${owner.orgId}/enter`, { method: 'POST', cookie: staff }),
      403,
    )
    expect(res.message).toContain('belum memberi izin')
  })

  it('lets support work in the tenant as an admin, logged as such', async () => {
    const { supportAccessUntil } = await grant(24)
    expect(supportAccessUntil).not.toBe(null)
    expect((await mine())?.supportAccessUntil).toBe(supportAccessUntil)

    await json(
      call(`/api/platform/tenants/${owner.orgId}/enter`, { method: 'POST', cookie: staff }),
    )
    const me = await json<{
      roles: string[]
      support: { endsAt: string } | null
      tenant: { id: string; members: number }
    }>(call('/api/me', { cookie: staff }))
    expect(me.roles).toEqual(['admin'])
    expect(me.support?.endsAt).toBeTruthy()
    // Named by our API: the visitor isn't a member, so isn't counted either.
    expect(me.tenant).toMatchObject({ id: owner.orgId, members: 1 })

    const customer = await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: staff, body: { name: 'PT Dibantu' } }),
      201,
    )
    const [row] = await admin
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.tenantId, owner.orgId), eq(schema.auditLog.entityId, customer.id)),
      )
    expect(row).toMatchObject({
      actorName: 'User platform-staff (support Fabrikasi)',
      impersonatorId: expect.any(String),
    })
    const entered = await admin
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.tenantId, owner.orgId),
          eq(schema.auditLog.entity, 'support_access'),
        ),
      )
    expect(entered.map((e) => e.action)).toEqual(['insert'])

    // Support can't extend its own access or touch billing.
    await json(
      call('/api/team/support-access', { method: 'PUT', cookie: staff, body: { hours: 168 } }),
      403,
    )
    await json(
      call('/api/billing/checkout', {
        method: 'POST',
        cookie: staff,
        body: { plan: 'bisnis', cycle: 'monthly' },
      }),
      403,
    )
  })

  it('ends when the tenant withdraws it, and on leaving', async () => {
    await grant(0)
    await json(call('/api/customers', { cookie: staff }), 403)

    await grant(24)
    await json(
      call(`/api/platform/tenants/${owner.orgId}/enter`, { method: 'POST', cookie: staff }),
    )
    await json(call('/api/customers', { cookie: staff }))
    await json(call('/api/platform/exit', { method: 'POST', cookie: staff }))
    await json(call('/api/customers', { cookie: staff }), 403)
    const log = await admin
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.tenantId, owner.orgId),
          eq(schema.auditLog.entity, 'support_access'),
        ),
      )
    expect(log.map((e) => e.action).sort()).toEqual(['delete', 'insert', 'insert'])
  })
})

describe('deleting a tenant', () => {
  it('only after the retention period, typing its name', async () => {
    const tenant = await signUpWithTenantInfo('platform-gone')
    await json(
      call(`/api/platform/tenants/${tenant.orgId}`, {
        method: 'DELETE',
        cookie: staff,
        body: { confirmName: 'CV platform-gone Teknik' },
      }),
      409,
    )
    await admin
      .update(schema.subscriptions)
      .set({ trialEndsOn: addDays(today, -120) })
      .where(eq(schema.subscriptions.tenantId, tenant.orgId))
    const detail = await json<{ purgeable: boolean; state: { phase: string } }>(
      call(`/api/platform/tenants/${tenant.orgId}`, { cookie: staff }),
    )
    expect(detail).toMatchObject({ purgeable: true, state: { phase: 'read_only' } })
    await json(
      call(`/api/platform/tenants/${tenant.orgId}`, {
        method: 'DELETE',
        cookie: staff,
        body: { confirmName: 'salah' },
      }),
      422,
    )
    await json(
      call(`/api/platform/tenants/${tenant.orgId}`, {
        method: 'DELETE',
        cookie: staff,
        body: { confirmName: 'CV platform-gone Teknik' },
      }),
    )
    const left = await admin
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, tenant.orgId))
    expect(left).toEqual([])
  })
})
