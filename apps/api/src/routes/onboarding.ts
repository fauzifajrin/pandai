import {
  brandingInput,
  businessProfileInput,
  markWhatsappTest,
  onboardingStatus,
  saveBranding,
  saveBusinessProfile,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

/** The owner's setup steps. Setting up the business is a settings change. */
export const onboarding = new Hono<AppEnv>()
  .use(requireTenant)
  .use(requirePermission('settings.edit'))
  .get('/', async (c) => c.json(await onboardingStatus(c.var.tx)))
  .put('/business', zValidator('json', businessProfileInput), async (c) =>
    c.json(await saveBusinessProfile(c.var.tx, c.req.valid('json'))),
  )
  .put('/branding', zValidator('json', brandingInput), async (c) =>
    c.json(await saveBranding(c.var.tx, c.req.valid('json'))),
  )
  .post('/whatsapp-test', async (c) => c.json(await markWhatsappTest(c.var.tx)))
