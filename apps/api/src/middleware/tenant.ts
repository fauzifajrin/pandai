import { schema, withTenant } from '@fabrikasi/db'
import { and, eq } from 'drizzle-orm'
import { createMiddleware } from 'hono/factory'
import { auth } from '../auth'
import { db } from '../db'
import type { AppEnv } from '../types'

/**
 * Requires a signed-in user who is still a member of their active tenant, then
 * runs the rest of the request inside one transaction scoped to that tenant.
 * A handler error rolls the transaction back.
 */
export const requireTenant = createMiddleware<AppEnv>(async (c, next) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!result) return c.json({ error: 'unauthorized' }, 401)

  const tenantId = result.session.activeOrganizationId
  if (!tenantId) return c.json({ error: 'no_active_tenant' }, 403)

  // The session keeps its active tenant after the user is removed from it.
  const [membership] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(
      and(eq(schema.member.organizationId, tenantId), eq(schema.member.userId, result.user.id)),
    )
  if (!membership) return c.json({ error: 'not_a_member' }, 403)

  c.set('user', result.user)
  c.set('session', result.session)
  c.set('tenantId', tenantId)
  c.set(
    'roles',
    membership.role.split(',').map((r) => r.trim()),
  )

  try {
    await withTenant(db, tenantId, async (tx) => {
      c.set('tx', tx)
      await next()
      // Hono has already turned the error into a response; rethrow to roll back.
      if (c.error) throw c.error
    })
  } catch (err) {
    if (err !== c.error) throw err
  }
})

/** Whether the request comes from a signed-in member of `tenantId`, e.g. staff previewing a public link. */
export async function isMemberRequest(headers: Headers, tenantId: string) {
  const result = await auth.api.getSession({ headers })
  if (!result) return false
  const [membership] = await db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(
      and(eq(schema.member.organizationId, tenantId), eq(schema.member.userId, result.user.id)),
    )
  return Boolean(membership)
}

export const managerRoles = ['owner', 'admin']

/** Whether the user may change tenant-wide settings. */
export const canManage = (roles: string[]) => roles.some((r) => managerRoles.includes(r))

/** Refuses the request unless the user is an owner or admin of the tenant. */
export const requireManager = createMiddleware<AppEnv>(async (c, next) => {
  if (!canManage(c.var.roles)) {
    return c.json(
      { error: 'forbidden', message: 'Hanya owner atau admin yang bisa mengubah ini' },
      403,
    )
  }
  await next()
})
