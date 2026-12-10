import {
  currentTaxMonth,
  exportCoretax,
  featureMissing,
  listTaxInvoices,
  todayIn,
  updateCoretaxSettings,
} from '@fabrikasi/core'
import { coretaxExportInput, coretaxSettingsInput, taxMonth } from '@fabrikasi/core/schemas'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { requireFeature, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** Faktur pajak keluaran per masa pajak, and the XML file Coretax imports. */
export const taxInvoices = new Hono<AppEnv>()
  .use(requireTenant)
  .get(
    '/',
    requirePermission('invoices.view'),
    zValidator('query', z.object({ month: taxMonth.optional() })),
    async (c) => {
      const today = todayIn()
      const month = c.req.valid('query').month ?? currentTaxMonth(today)
      return c.json({
        ...(await listTaxInvoices(c.var.tx, month)),
        today,
        exportBlocked: featureMissing(c.var.subscription.plan, 'taxExport'),
      })
    },
  )
  .post(
    '/export',
    requirePermission('invoices.edit'),
    requireFeature('taxExport'),
    zValidator('json', coretaxExportInput),
    async (c) => {
      const { xml, filename } = await exportCoretax(c.var.tx, c.req.valid('json').ids)
      return c.body(xml, 200, {
        'content-type': 'application/xml; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'private, no-store',
      })
    },
  )
  .put(
    '/settings',
    requirePermission('settings.edit'),
    zValidator('json', coretaxSettingsInput),
    async (c) => c.json(await updateCoretaxSettings(c.var.tx, c.req.valid('json'))),
  )
