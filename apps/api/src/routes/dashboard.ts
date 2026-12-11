import { dashboardData, dashboardTrend, dashboardTrendQuery } from '@fabrikasi/core'
import { hasFeature } from '@fabrikasi/core/plans'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { allowed, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** Summary cards, what needs attention and profit per project; each part only for roles that may see it. */
export const dashboard = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', async (c) =>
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
        quotes: allowed(c, 'quotes.view'),
        stock: allowed(c, 'stock.view'),
      }),
    ),
  )
  // Money in and out and quote outcomes over the last 6 or 12 months.
  .get('/trend', zValidator('query', dashboardTrendQuery), async (c) =>
    c.json(
      await dashboardTrend(c.var.tx, c.req.valid('query').months, {
        cash: allowed(c, 'cash.view'),
        quotes: allowed(c, 'quotes.view'),
      }),
    ),
  )
