import {
  aiUsageByTenant,
  confirmTransfer,
  enterTenant,
  extendTrial,
  getAiConfig,
  isPlatformAdmin,
  leaveTenant,
  listPlatformTenants,
  platformTenant,
  purgeTenant,
  saveAiConfig,
  setTenantSuspended,
} from '@fabrikasi/core'
import { aiProviders, builtInModelPrices, modelSpecPattern } from '@fabrikasi/core/assistant'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { forgetAiConfig } from '../assistant/model'
import { auth, type Session } from '../auth'
import { db } from '../db'
import { env } from '../env'
import { storage } from '../storage'

type PlatformEnv = { Variables: { user: Session['user']; session: Session['session'] } }

const signedIn = createMiddleware<PlatformEnv>(async (c, next) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!result) return c.json({ error: 'unauthorized' as const }, 401)
  c.set('user', result.user)
  c.set('session', result.session)
  await next()
})

const platformAdminOnly = createMiddleware<PlatformEnv>(async (c, next) => {
  if (!(await isPlatformAdmin(db, c.var.user.id))) {
    return c.json(
      { error: 'forbidden' as const, message: 'Hanya untuk admin platform Fabrikasi' },
      403,
    )
  }
  await next()
})

const price = z.number().min(0).max(1000)
const aiConfigInput = z.object({
  chatModel: z.string().trim().regex(modelSpecPattern, 'Tulis model sebagai provider:model'),
  /** USD per million tokens, per `provider:model`. */
  prices: z
    .record(
      z.string().regex(modelSpecPattern),
      z.object({ input: price, output: price, cacheRead: price, cacheWrite: price }),
    )
    .refine((r) => Object.keys(r).length <= 50, 'Terlalu banyak model'),
  usdRate: z.number().min(1000).max(100_000),
})

/** Which AI providers have a key on this server. */
const providerKeys = () => ({
  anthropic: Boolean(env.ANTHROPIC_API_KEY),
  openai: Boolean(env.OPENAI_API_KEY),
  google: Boolean(env.GOOGLE_GENERATIVE_AI_API_KEY),
  compatible: Boolean(env.AI_COMPATIBLE_BASE_URL),
})

const tenantParam = zValidator('param', z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }))
const admin = (c: { var: PlatformEnv['Variables'] }) => ({
  id: c.var.user.id,
  name: c.var.user.name,
})

/** The platform's back office (PRD: super-admin). */
export const platform = new Hono<PlatformEnv>()
  .use(signedIn)
  .get('/me', async (c) => c.json({ admin: await isPlatformAdmin(db, c.var.user.id) }))
  // Leaving a support visit works even after the admin role is gone.
  .post('/exit', async (c) => {
    await leaveTenant(db, admin(c), c.var.session.id)
    return c.json({ ok: true })
  })
  .use(platformAdminOnly)
  .get('/tenants', async (c) => c.json(await listPlatformTenants(db, c.var.user.id)))
  // The AI assistant: which model answers, what models cost, and each tenant's use this month.
  .get('/assistant', async (c) => {
    const [config, usage] = await Promise.all([
      getAiConfig(db, env.AI_CHAT_MODEL),
      aiUsageByTenant(db),
    ])
    return c.json({
      config,
      providers: aiProviders,
      keys: providerKeys(),
      builtInPrices: builtInModelPrices,
      usage,
    })
  })
  .put('/assistant', zValidator('json', aiConfigInput), async (c) => {
    await saveAiConfig(db, c.var.user.id, c.req.valid('json'))
    forgetAiConfig()
    return c.json(await getAiConfig(db, env.AI_CHAT_MODEL))
  })
  .get('/tenants/:id', tenantParam, async (c) =>
    c.json(await platformTenant(db, c.var.user.id, c.req.valid('param').id)),
  )
  .post(
    '/tenants/:id/suspend',
    tenantParam,
    zValidator('json', z.object({ reason: z.string().trim().min(1, 'Isi alasannya').max(300) })),
    async (c) => {
      await setTenantSuspended(db, admin(c), c.req.valid('param').id, c.req.valid('json'))
      return c.json({ ok: true })
    },
  )
  .post('/tenants/:id/unsuspend', tenantParam, async (c) => {
    await setTenantSuspended(db, admin(c), c.req.valid('param').id, null)
    return c.json({ ok: true })
  })
  .post(
    '/tenants/:id/trial',
    tenantParam,
    zValidator('json', z.object({ days: z.number().int().min(1).max(90) })),
    async (c) => {
      await extendTrial(db, admin(c), c.req.valid('param').id, c.req.valid('json').days)
      return c.json({ ok: true })
    },
  )
  .post(
    '/tenants/:id/invoices/:invoiceId/confirm',
    zValidator(
      'param',
      z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), invoiceId: z.uuid() }),
    ),
    async (c) => {
      const { id, invoiceId } = c.req.valid('param')
      await confirmTransfer(db, admin(c), id, invoiceId)
      return c.json({ ok: true })
    },
  )
  .post('/tenants/:id/enter', tenantParam, async (c) =>
    c.json(await enterTenant(db, admin(c), c.var.session.id, c.req.valid('param').id)),
  )
  .delete(
    '/tenants/:id',
    tenantParam,
    zValidator('json', z.object({ confirmName: z.string() })),
    async (c) => {
      const { id } = c.req.valid('param')
      const detail = await platformTenant(db, c.var.user.id, id)
      if (c.req.valid('json').confirmName.trim() !== detail.name) {
        return c.json(
          { error: 'invalid_input' as const, message: 'Ketik nama tenant persis untuk menghapus' },
          422,
        )
      }
      const keys = await purgeTenant(db, c.var.user.id, id)
      for (const key of keys) {
        await storage.remove(key).catch((err) => console.error('[platform] remove file', key, err))
      }
      return c.json({ ok: true, files: keys.length })
    },
  )
