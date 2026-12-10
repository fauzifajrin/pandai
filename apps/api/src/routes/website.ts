import { getWebsite, saveWebsite, setWebsitePublished, websiteSources } from '@fabrikasi/core'
import { addons } from '@fabrikasi/core/plans'
import { websiteInput } from '@fabrikasi/core/website'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'
import { homeTenantId } from '../website/home'

const addonMessage = `${addons.website.name} adalah add-on berbayar. Aktifkan di Pengaturan → Langganan.`

/** Saving and publishing need the Website add-on (every add-on is on during the trial). */
const requireAddon = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.subscription.addons.includes('website')) {
    return c.json({ error: 'plan_limit' as const, message: addonMessage }, 402)
  }
  await next()
})

/** The company website editor. Owners and admins only, like the other company settings. */
export const website = new Hono<AppEnv>()
  .use(requireTenant)
  .use(requirePermission('settings.edit'))
  .get('/', async (c) =>
    c.json({
      ...(await getWebsite(c.var.tx)),
      addonActive: c.var.subscription.addons.includes('website'),
      trial: c.var.subscription.phase === 'trial',
      /** Also shown at `/` to visitors who aren't signed in. */
      home: c.var.tenantId === (await homeTenantId()),
    }),
  )
  .get('/sources', async (c) => c.json(await websiteSources(c.var.tx)))
  .put('/', requireAddon, zValidator('json', websiteInput), async (c) =>
    c.json(await saveWebsite(c.var.tx, c.req.valid('json'))),
  )
  .post('/publish', zValidator('json', z.object({ published: z.boolean() })), async (c) => {
    const { published } = c.req.valid('json')
    // Taking the site offline never needs the add-on.
    if (published && !c.var.subscription.addons.includes('website')) {
      return c.json({ error: 'plan_limit' as const, message: addonMessage }, 402)
    }
    return c.json(await setWebsitePublished(c.var.tx, published))
  })
