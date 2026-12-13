import { addDays, todayIn } from '@fabrikasi/core'
import { createDb, schema } from '@fabrikasi/db'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUp, signUpWithTenantInfo } from './helpers'

type Billing = {
  subscription: { trialEndsOn: string }
  state: { phase: string; readOnly: boolean }
}

const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
const extraOrgs: string[] = []

afterAll(async () => {
  if (extraOrgs.length) {
    await admin.delete(schema.organization).where(inArray(schema.organization.id, extraOrgs))
  }
  await admin.$client.end()
  await cleanup()
})

/** Another business for a user who already has one; it becomes the active one. */
async function createAnother(cookie: string, label: string) {
  const org = await json<{ id: string }>(
    call('/api/auth/organization/create', {
      method: 'POST',
      cookie,
      body: { name: `CV ${label}`, slug: `cv-${label}-${crypto.randomUUID().slice(0, 8)}` },
    }),
  )
  extraOrgs.push(org.id)
  return org.id
}

const trial = (cookie: string) =>
  json<{ trialAvailable: boolean }>(call('/api/account/trial', { cookie }))
const billing = (cookie: string) => json<Billing>(call('/api/billing', { cookie }))

describe('one free trial per account', () => {
  it('gives the trial to the first business only, and keeps the claim after deleting it', async () => {
    expect((await call('/api/account/trial')).status).toBe(401)
    const fresh = await signUp('trial-fresh')
    expect(await trial(fresh.cookie)).toEqual({ trialAvailable: true })

    const owner = await signUpWithTenantInfo('trial-owner')
    const first = await billing(owner.cookie)
    expect(first.state.phase).toBe('trial')
    expect(first.subscription.trialEndsOn).toBe(addDays(todayIn(), 14))
    expect(await trial(owner.cookie)).toEqual({ trialAvailable: false })

    // The second business must subscribe before it can be used: no trial, no grace.
    const second = await createAnother(owner.cookie, 'trial-second')
    const state = await billing(owner.cookie)
    expect(state.state).toMatchObject({ phase: 'read_only', readOnly: true })
    const refused = await call('/api/customers', {
      method: 'POST',
      cookie: owner.cookie,
      body: { name: 'PT Coba' },
    })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { error: string }).error).toBe('read_only')
    // Choosing a plan and paying stays open.
    const checkout = await call('/api/billing/checkout', {
      method: 'POST',
      cookie: owner.cookie,
      body: { plan: 'starter', cycle: 'monthly' },
    })
    expect(checkout.status).toBe(201)

    // Deleting the business that had the trial doesn't hand out another one.
    await json(
      call('/api/auth/organization/delete', {
        method: 'POST',
        cookie: owner.cookie,
        body: { organizationId: owner.orgId },
      }),
    )
    await json(
      call('/api/auth/organization/delete', {
        method: 'POST',
        cookie: owner.cookie,
        body: { organizationId: second },
      }),
    )
    await createAnother(owner.cookie, 'trial-third')
    expect((await billing(owner.cookie)).state.phase).toBe('read_only')
    expect(await trial(owner.cookie)).toEqual({ trialAvailable: false })
  })

  it('lets a platform admin start as many trials as needed', async () => {
    const staff = await signUp('trial-staff')
    await admin.insert(schema.platformAdmins).values({ userId: staff.userId })
    try {
      await createAnother(staff.cookie, 'trial-staff-one')
      expect((await billing(staff.cookie)).state.phase).toBe('trial')
      await createAnother(staff.cookie, 'trial-staff-two')
      expect((await billing(staff.cookie)).state.phase).toBe('trial')
      expect(await trial(staff.cookie)).toEqual({ trialAvailable: true })
      const claims = await admin
        .select()
        .from(schema.trialClaims)
        .where(eq(schema.trialClaims.userId, staff.userId))
      expect(claims).toHaveLength(0)
    } finally {
      await admin
        .delete(schema.platformAdmins)
        .where(eq(schema.platformAdmins.userId, staff.userId))
    }
  })
})
