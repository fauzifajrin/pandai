import { withTenant } from '@fabrikasi/db'
import { createMiddleware } from 'hono/factory'
import { auth } from '../auth'
import { db } from '../db'
import type { AppEnv } from '../types'

/**
 * Requires a signed-in user with an active tenant, then runs the rest of the
 * request inside one transaction scoped to that tenant. A handler error rolls
 * the transaction back.
 */
export const requireTenant = createMiddleware<AppEnv>(async (c, next) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!result) return c.json({ error: 'unauthorized' }, 401)

  const tenantId = result.session.activeOrganizationId
  if (!tenantId) return c.json({ error: 'no_active_tenant' }, 403)

  c.set('user', result.user)
  c.set('session', result.session)
  c.set('tenantId', tenantId)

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
