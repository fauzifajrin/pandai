import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUp, signUpWithTenantInfo } from './helpers'

type Team = {
  members: { id: string; userId: string; role: string; email: string }[]
  invitations: { id: string; email: string; role: string; invitedBy: string }[]
  me: string
  canManage: boolean
}

let owner = { cookie: '', userId: '', orgId: '' }
let invitationId = ''
let staffEmail = ''

beforeAll(async () => {
  owner = await signUpWithTenantInfo('team-owner')
})

afterAll(cleanup)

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
