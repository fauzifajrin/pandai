import { schema } from '@fabrikasi/db'
import { zValidator } from '@hono/zod-validator'
import { and, asc, eq, gt } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { Hono } from 'hono'
import { z } from 'zod'
import { db } from '../db'
import { allowed, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const { invitation, member, organization, user } = schema
const inviter = alias(user, 'inviter')

/** Members and pending invitations of the active tenant. Changes go through Better Auth. */
export const team = new Hono<AppEnv>().use(requireTenant).get('/', async (c) => {
  const tenantId = c.var.tenantId
  // Sequential: the transaction's single connection runs one query at a time.
  const [org] = await c.var.tx
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, tenantId))
  const members = await c.var.tx
    .select({
      id: member.id,
      userId: member.userId,
      role: member.role,
      joinedAt: member.createdAt,
      name: user.name,
      email: user.email,
    })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, tenantId))
    .orderBy(asc(member.createdAt))
  const invitations = await c.var.tx
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      invitedBy: inviter.name,
    })
    .from(invitation)
    .innerJoin(inviter, eq(inviter.id, invitation.inviterId))
    .where(
      and(
        eq(invitation.organizationId, tenantId),
        eq(invitation.status, 'pending'),
        gt(invitation.expiresAt, new Date()),
      ),
    )
    .orderBy(asc(invitation.createdAt))
  return c.json({
    organizationName: org?.name ?? '',
    members,
    invitations,
    me: c.var.user.id,
    canManage: allowed(c, 'team.manage'),
  })
})

/**
 * What an invitation link shows before the invitee signs in. The random id in
 * the link is the secret; accepting still requires signing in with the invited email.
 */
export const invitations = new Hono<AppEnv>().get(
  '/:id',
  zValidator('param', z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) })),
  async (c) => {
    const [row] = await db
      .select({
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        organizationName: organization.name,
        inviterName: user.name,
      })
      .from(invitation)
      .innerJoin(organization, eq(organization.id, invitation.organizationId))
      .innerJoin(user, eq(user.id, invitation.inviterId))
      .where(eq(invitation.id, c.req.valid('param').id))
    if (row?.status !== 'pending' || row.expiresAt < new Date()) {
      return c.json({ valid: false as const })
    }
    const { status: _status, ...details } = row
    return c.json({ valid: true as const, ...details })
  },
)
