import {
  companyProfileInput,
  documentPreviewQuery,
  documentSettingsInput,
  getSettings,
  updateCompanyProfile,
  updateDocumentSettings,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import { documentPreviewFile, pdfResponse } from '../pdf'
import type { AppEnv } from '../types'

export const settings = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', async (c) =>
    c.json({ ...(await getSettings(c.var.tx)), canEdit: allowed(c, 'settings.edit') }),
  )
  // A sample quote or invoice in a template, for choosing one in Pengaturan → Dokumen.
  .get('/document-preview', zValidator('query', documentPreviewQuery), async (c) =>
    pdfResponse(await documentPreviewFile(c.var.tx, c.req.valid('query'))),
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
