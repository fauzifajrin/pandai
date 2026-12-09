import { permissionsOf } from '@fabrikasi/core/permissions'
import { plans } from '@fabrikasi/core/plans'
import { schema } from '@fabrikasi/db'
import { count, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { emailEnabled } from '../email'
import { requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** The signed-in member's roles and what they allow in the active tenant. */
export const me = new Hono<AppEnv>().use(requireTenant).get('/', async (c) => {
  // Named here rather than by Better Auth, which drops a support visit's tenant
  // from the session because the visitor isn't a member.
  const [org] = await c.var.tx
    .select({ name: schema.organization.name })
    .from(schema.organization)
    .where(eq(schema.organization.id, c.var.tenantId))
  const [members] = await c.var.tx
    .select({ n: count() })
    .from(schema.member)
    .where(eq(schema.member.organizationId, c.var.tenantId))
  return c.json({
    userId: c.var.user.id,
    tenant: { id: c.var.tenantId, name: org?.name ?? '', members: members?.n ?? 0 },
    // Whether this server can send email, e.g. a quote to the customer.
    emailEnabled: emailEnabled(),
    roles: c.var.roles,
    permissions: permissionsOf(c.var.roles),
    support: c.var.support
      ? { endsAt: c.var.support.endsAt.toISOString(), tenantName: org?.name ?? '' }
      : null,
    // For the banner every member sees, and the menus a plan leaves out.
    subscription: {
      phase: c.var.subscription.phase,
      plan: c.var.subscription.plan,
      accessEnd: c.var.subscription.accessEnd,
      graceEnd: c.var.subscription.graceEnd,
      deleteOn: c.var.subscription.deleteOn,
      readOnly: c.var.subscription.readOnly,
      features: plans[c.var.subscription.plan].features,
      addons: c.var.subscription.addons,
    },
  })
})
