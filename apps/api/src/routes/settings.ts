import {
  companyProfileInput,
  documentSettingsInput,
  getSettings,
  updateCompanyProfile,
  updateDocumentSettings,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

export const settings = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', async (c) =>
    c.json({ ...(await getSettings(c.var.tx)), canEdit: allowed(c, 'settings.edit') }),
  )
  .put(
    '/company',
    requirePermission('settings.edit'),
    zValidator('json', companyProfileInput),
    async (c) =>
      c.json({
        ...(await updateCompanyProfile(c.var.tx, c.req.valid('json'))),
        canEdit: true,
      }),
  )
  .put(
    '/documents',
    requirePermission('settings.edit'),
    zValidator('json', documentSettingsInput),
    async (c) =>
      c.json({
        ...(await updateDocumentSettings(c.var.tx, c.req.valid('json'))),
        canEdit: true,
      }),
  )
