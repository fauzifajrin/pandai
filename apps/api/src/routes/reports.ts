import { reportData, reportQuery } from '@fabrikasi/core'
import { hasFeature } from '@fabrikasi/core/plans'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** The reports page: sales, money and projects for the period, each area only for roles that may see it. */
export const reports = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', requirePermission('reports.view'), zValidator('query', reportQuery), async (c) =>
    c.json(
      await reportData(c.var.tx, c.req.valid('query').period, {
        quotes: allowed(c, 'quotes.view'),
        leads: allowed(c, 'leads.view'),
        cash: allowed(c, 'cash.view'),
        receivables: allowed(c, 'invoices.view'),
        purchases: allowed(c, 'purchases.view'),
        projects: allowed(c, 'projects.view'),
        projectValue: allowed(c, 'projects.value'),
        profit:
          allowed(c, 'projects.value') &&
          allowed(c, 'cash.view') &&
          hasFeature(c.var.subscription.plan, 'projectProfit'),
        plan: allowed(c, 'costing.view'),
        stock: allowed(c, 'stock.view'),
      }),
    ),
  )
