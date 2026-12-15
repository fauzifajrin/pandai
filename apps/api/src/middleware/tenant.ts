import { activeSupportSession, featureMissing, loadSubscription } from '@fabrikasi/core'
import { can, type Permission } from '@fabrikasi/core/permissions'
import type { PlanFeature } from '@fabrikasi/core/plans'
import { schema, withTenant } from '@fabrikasi/db'
import { and, eq } from 'drizzle-orm'
import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { auth } from '../auth'
import { db } from '../db'
import type { AppEnv } from '../types'

const reads = new Set(['GET', 'HEAD', 'OPTIONS'])

/** What a read-only tenant may still change: paying, its notifications. */
const writableWhenReadOnly = (path: string) =>
  path.startsWith('/api/billing') || path.startsWith('/api/notifications')

/** What a suspended tenant may still open: who it is and why it's suspended. */
const openWhenSuspended = (path: string) => path === '/api/me' || path === '/api/billing'

/**
 * Requires a signed-in user who is still a member of their active tenant, then
 * runs the rest of the request inside one transaction scoped to that tenant.
 * A handler error rolls the transaction back. A lapsed subscription makes the
 * tenant read-only; a suspended one shuts it.
 */
export const requireTenant = createMiddleware<AppEnv>(async (c, next) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!result) return c.json({ error: 'unauthorized' }, 401)

  const tenantId = result.session.activeOrganizationId
  if (!tenantId) return c.json({ error: 'no_active_tenant' }, 403)

  // The active tenant belongs to the session, shared by every tab. A tab still
  // showing another tenant names it, so it can't read or save into this one.
  const shown = c.req.header('x-tenant')
  if (shown && shown !== tenantId) {
    return c.json(
      { error: 'tenant_changed' as const, message: 'Usaha aktif sudah diganti di tab lain' },
      409,
    )
  }

  // The session keeps its active tenant after the user is removed from it.
  const [membership] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(
      and(eq(schema.member.organizationId, tenantId), eq(schema.member.userId, result.user.id)),
    )
  // A platform admin on a support visit the tenant allowed works as an admin.
  const support = membership
    ? null
    : await activeSupportSession(db, {
        sessionId: result.session.id,
        tenantId,
        userId: result.user.id,
      })
  if (!membership && !support) return c.json({ error: 'not_a_member' }, 403)

  c.set('user', result.user)
  c.set('session', result.session)
  c.set('tenantId', tenantId)
  c.set('support', support)
  c.set('roles', membership ? membership.role.split(',').map((r) => r.trim()) : ['admin'])

  let refused: Response | null = null
  let settle = () => {}
  c.set(
    'settled',
    new Promise<void>((resolve) => {
      settle = resolve
    }),
  )
  try {
    await withTenant(
      db,
      tenantId,
      async (tx) => {
        c.set('tx', tx)
        const { subscription, state } = await loadSubscription(tx, tenantId)
        c.set('subscription', state)
        // The tenant can take its permission back at any time.
        if (
          support &&
          !(subscription.supportAccessUntil && subscription.supportAccessUntil > new Date())
        ) {
          refused = c.json(
            {
              error: 'not_a_member' as const,
              message: 'Izin akses support dari tenant sudah berakhir',
            },
            403,
          )
          return
        }
        const path = c.req.path
        if (state.phase === 'suspended' && !(reads.has(c.req.method) && openWhenSuspended(path))) {
          refused = c.json(
            {
              error: 'suspended' as const,
              message: 'Akun ini ditangguhkan. Hubungi support Pandai.',
            },
            403,
          )
          return
        }
        if (state.readOnly && !reads.has(c.req.method) && !writableWhenReadOnly(path)) {
          refused = c.json(
            {
              error: 'read_only' as const,
              message:
                'Langganan tidak aktif, jadi data hanya bisa dilihat. Bayar tagihan di Pengaturan → Langganan untuk lanjut.',
            },
            403,
          )
          return
        }
        await next()
        // Hono has already turned the error into a response; rethrow to roll back.
        if (c.error) throw c.error
      },
      support
        ? {
            id: result.user.id,
            name: `${result.user.name} (support Pandai)`,
            impersonatorId: result.user.id,
          }
        : { id: result.user.id, name: result.user.name },
    )
  } catch (err) {
    if (err !== c.error) throw err
  } finally {
    settle()
  }
  if (refused) return refused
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

/**
 * Refuses changes to a module the tenant's plan leaves out. Reading stays open,
 * so documents made before a downgrade can still be opened, unless `reads` is set.
 */
export const requireFeature = (feature: PlanFeature, { reads: gateReads = false } = {}) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const problem = featureMissing(c.var.subscription.plan, feature)
    if (problem && (gateReads || !reads.has(c.req.method))) {
      return c.json({ error: 'plan_limit' as const, message: problem }, 402)
    }
    await next()
  })
