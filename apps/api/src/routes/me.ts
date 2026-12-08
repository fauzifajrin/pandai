import { permissionsOf } from '@fabrikasi/core/permissions'
import { Hono } from 'hono'
import { requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** The signed-in member's roles and what they allow in the active tenant. */
export const me = new Hono<AppEnv>().use(requireTenant).get('/', (c) =>
  c.json({
    userId: c.var.user.id,
    roles: c.var.roles,
    permissions: permissionsOf(c.var.roles),
  }),
)
