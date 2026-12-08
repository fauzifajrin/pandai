import { permissionsOf } from '@fabrikasi/core/permissions'
import { plans } from '@fabrikasi/core/plans'
import { Hono } from 'hono'
import { requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** The signed-in member's roles and what they allow in the active tenant. */
export const me = new Hono<AppEnv>().use(requireTenant).get('/', (c) =>
  c.json({
    userId: c.var.user.id,
    roles: c.var.roles,
    permissions: permissionsOf(c.var.roles),
    // For the banner every member sees, and the menus a plan leaves out.
    subscription: {
      phase: c.var.subscription.phase,
      plan: c.var.subscription.plan,
      accessEnd: c.var.subscription.accessEnd,
      graceEnd: c.var.subscription.graceEnd,
      deleteOn: c.var.subscription.deleteOn,
      readOnly: c.var.subscription.readOnly,
      features: plans[c.var.subscription.plan].features,
    },
  }),
)
