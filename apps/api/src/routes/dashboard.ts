import { dashboardData } from '@fabrikasi/core'
import { hasFeature } from '@fabrikasi/core/plans'
import { Hono } from 'hono'
import { allowed, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** Summary cards and profit per project; each part only for roles that may see it. */
export const dashboard = new Hono<AppEnv>().use(requireTenant).get('/', async (c) =>
  c.json(
    await dashboardData(c.var.tx, {
      cash: allowed(c, 'cash.view'),
      receivables: allowed(c, 'invoices.view'),
      projects: allowed(c, 'projects.view'),
      profit:
        allowed(c, 'projects.value') &&
        allowed(c, 'cash.view') &&
        hasFeature(c.var.subscription.plan, 'projectProfit'),
      plan: allowed(c, 'costing.view'),
      leads: allowed(c, 'leads.view'),
    }),
  ),
)
