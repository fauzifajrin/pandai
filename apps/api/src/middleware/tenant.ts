import { can, type Permission } from '@fabrikasi/core/permissions'
import { schema, withTenant } from '@fabrikasi/db'
import { and, eq } from 'drizzle-orm'
import type { Context } from 'hono'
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
    await withTenant(
      db,
      tenantId,
      async (tx) => {
        c.set('tx', tx)
        await next()
        // Hono has already turned the error into a response; rethrow to roll back.
        if (c.error) throw c.error
      },
      { id: result.user.id, name: result.user.name },
    )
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

/** Whether the signed-in member holds `permission` in the active tenant. */
export const allowed = (c: Context<AppEnv>, permission: Permission) => can(c.var.roles, permission)

/** Refuses the request unless the member's role grants one of `permissions`. */
export const requirePermission = (...permissions: [Permission, ...Permission[]]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!permissions.some((p) => allowed(c, p))) {
      return c.json(
        { error: 'forbidden' as const, message: 'Peranmu tidak punya akses untuk ini' },
        403,
      )
    }
    await next()
  })
