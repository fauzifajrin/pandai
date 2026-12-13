import { addDays, todayIn } from '@fabrikasi/core'
import { createDb, schema } from '@fabrikasi/db'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUp, signUpWithTenantInfo } from './helpers'

type Team = {
  members: { id: string; userId: string; role: string; email: string }[]
  invitations: { id: string | null; email: string; role: string; invitedBy: string }[]
  me: string
  canManage: boolean
}

let owner = { cookie: '', userId: '', orgId: '' }
let invitationId = ''
let staffEmail = ''

beforeAll(async () => {
  owner = await signUpWithTenantInfo('team-owner')
})

const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')

afterAll(async () => {
  await admin.$client.end()
  await cleanup()
})

const invite = (cookie: string, email: string, role: string) =>
  json<{ id: string }>(
    call('/api/auth/organization/invite-member', {
      method: 'POST',
      cookie,
      body: { email, role },
    }),
  )
const freshEmail = (label: string) => `${label}-${crypto.randomUUID().slice(0, 8)}@example.test`

describe('team and invitations', () => {
  it('lets the owner invite by email and lists the pending invitation', async () => {
    staffEmail = `team-staff-${crypto.randomUUID().slice(0, 8)}@example.test`
    const invitation = await json<{ id: string }>(
      call('/api/auth/organization/invite-member', {
        method: 'POST',
        cookie: owner.cookie,
        body: { email: staffEmail, role: 'member' },
      }),
    )
    invitationId = invitation.id

    const team = await json<Team>(call('/api/team', { cookie: owner.cookie }))
    expect(team.canManage).toBe(true)
    expect(team.members).toHaveLength(1)
    expect(team.invitations).toEqual([
      expect.objectContaining({ email: staffEmail, role: 'member', invitedBy: 'User team-owner' }),
    ])
  })

  it('shows invitation details publicly, by link only', async () => {
    const details = await json<Record<string, unknown>>(call(`/api/invitations/${invitationId}`))
    expect(details).toMatchObject({
      valid: true,
      email: staffEmail,
      role: 'member',
      organizationName: 'CV team-owner Teknik',
      inviterName: 'User team-owner',
    })
    expect(await json(call('/api/invitations/does-not-exist'))).toEqual({ valid: false })
  })

  it('only the invited email can accept', async () => {
    const someoneElse = await signUp('team-other')
    const res = await call('/api/auth/organization/accept-invitation', {
      method: 'POST',
      cookie: someoneElse.cookie,
      body: { invitationId },
    })
    expect(res.status).toBe(403)
  })

  it('adds the invitee as staff, who can read but not manage', async () => {
    const staff = await signUp('team-staff', staffEmail)
    await json(
      call('/api/auth/organization/accept-invitation', {
        method: 'POST',
        cookie: staff.cookie,
        body: { invitationId },
      }),
    )

    // Accepting makes the tenant active, so tenant routes work straight away.
    const team = await json<Team>(call('/api/team', { cookie: staff.cookie }))
    expect(team.canManage).toBe(false)
    expect(team.members.map((m) => m.role)).toEqual(['owner', 'member'])
    expect(team.invitations).toEqual([])
    expect(await json(call(`/api/invitations/${invitationId}`))).toEqual({ valid: false })

    const invite = await call('/api/auth/organization/invite-member', {
      method: 'POST',
      cookie: staff.cookie,
      body: { email: 'x@example.test', role: 'member' },
    })
    expect(invite.status).toBe(403)

    // Promoted to admin, the same session may change settings.
    const staffMember = team.members.find((m) => m.userId === staff.userId)
    await json(
      call('/api/auth/organization/update-member-role', {
        method: 'POST',
        cookie: owner.cookie,
        body: { memberId: staffMember?.id, role: 'admin' },
      }),
    )
    const settings = await json<{ canEdit: boolean }>(
      call('/api/settings', { cookie: staff.cookie }),
    )
    expect(settings.canEdit).toBe(true)

    // Removed, the session loses the tenant.
    await json(
      call('/api/auth/organization/remove-member', {
        method: 'POST',
        cookie: owner.cookie,
        body: { memberIdOrEmail: staffMember?.id },
      }),
    )
    expect((await call('/api/team', { cookie: staff.cookie })).status).toBe(403)
  })
})

describe('invitation links stay with those who manage the team', () => {
  it('hides the link secret from members without team.manage', async () => {
    const boss = await signUpWithTenantInfo('team-secret-owner')
    const viewer = await addMember(boss.cookie, 'team-secret-viewer', 'viewer')
    const email = freshEmail('team-secret-admin')
    const sent = await invite(boss.cookie, email, 'admin')

    // A viewer could otherwise sign up with that email and join as admin.
    const seen = await json<Team>(call('/api/team', { cookie: viewer }))
    expect(seen.canManage).toBe(false)
    expect(seen.invitations).toEqual([expect.objectContaining({ email, role: 'admin', id: null })])
    expect(JSON.stringify(seen)).not.toContain(sent.id)

    const managed = await json<Team>(call('/api/team', { cookie: boss.cookie }))
    expect(managed.invitations).toEqual([expect.objectContaining({ email, id: sent.id })])
  })
})

describe('a suspended or lapsed tenant', () => {
  const setSubscription = (
    orgId: string,
    values: Partial<typeof schema.subscriptions.$inferInsert>,
  ) =>
    admin.update(schema.subscriptions).set(values).where(eq(schema.subscriptions.tenantId, orgId))

  it('can’t change its team or organization while suspended', async () => {
    const boss = await signUpWithTenantInfo('team-suspended')
    await addMember(boss.cookie, 'team-suspended-staff', 'viewer')
    const pending = await invite(boss.cookie, freshEmail('team-suspended-pending'), 'viewer')
    const team = await json<Team>(call('/api/team', { cookie: boss.cookie }))
    const staff = team.members.find((m) => m.role === 'viewer')
    await setSubscription(boss.orgId, { suspendedAt: new Date(), suspendReason: 'tes' })

    const attempts = [
      call('/api/auth/organization/update-member-role', {
        method: 'POST',
        cookie: boss.cookie,
        body: { memberId: staff?.id, role: 'admin' },
      }),
      call('/api/auth/organization/remove-member', {
        method: 'POST',
        cookie: boss.cookie,
        body: { memberIdOrEmail: staff?.id },
      }),
      call('/api/auth/organization/update', {
        method: 'POST',
        cookie: boss.cookie,
        body: { data: { name: 'Nama baru' } },
      }),
      call('/api/auth/organization/cancel-invitation', {
        method: 'POST',
        cookie: boss.cookie,
        body: { invitationId: pending.id },
      }),
      call('/api/auth/organization/delete', {
        method: 'POST',
        cookie: boss.cookie,
        body: { organizationId: boss.orgId },
      }),
    ]
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(403)
      expect(((await res.json()) as { message: string }).message).toContain('ditangguhkan')
    }
    const [org] = await admin
      .select({ name: schema.organization.name })
      .from(schema.organization)
      .where(eq(schema.organization.id, boss.orgId))
    expect(org?.name).toBe('CV team-suspended Teknik')
    const [still] = await admin
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(eq(schema.member.id, staff?.id ?? ''))
    expect(still?.role).toBe('viewer')

    // Reopened, the same changes go through.
    await setSubscription(boss.orgId, { suspendedAt: null, suspendReason: null })
    await json(
      call('/api/auth/organization/update-member-role', {
        method: 'POST',
        cookie: boss.cookie,
        body: { memberId: staff?.id, role: 'finance' },
      }),
    )
  })

  it('can’t take in new members while suspended or read-only', async () => {
    const boss = await signUpWithTenantInfo('team-lapsed')
    const email = freshEmail('team-lapsed-new')
    const sent = await invite(boss.cookie, email, 'viewer')
    const newcomer = await signUp('team-lapsed-new', email)
    const accept = () =>
      call('/api/auth/organization/accept-invitation', {
        method: 'POST',
        cookie: newcomer.cookie,
        body: { invitationId: sent.id },
      })

    await setSubscription(boss.orgId, { suspendedAt: new Date(), suspendReason: 'tes' })
    const suspended = await accept()
    expect(suspended.status).toBe(403)
    expect(((await suspended.json()) as { message: string }).message).toContain('ditangguhkan')

    const today = todayIn()
    await setSubscription(boss.orgId, {
      suspendedAt: null,
      suspendReason: null,
      trialEndsOn: addDays(today, -60),
    })
    const lapsed = await accept()
    expect(lapsed.status).toBe(403)
    expect(((await lapsed.json()) as { message: string }).message).toContain('tidak aktif')

    await setSubscription(boss.orgId, { trialEndsOn: addDays(today, 7) })
    await json(accept())
  })
})
