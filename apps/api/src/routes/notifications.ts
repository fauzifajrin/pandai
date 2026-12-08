import { listNotifications, markNotificationsSeen } from '@fabrikasi/core'
import { Hono } from 'hono'
import { requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

export const notifications = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', async (c) =>
    c.json(await listNotifications(c.var.tx, { userId: c.var.user.id, roles: c.var.roles })),
  )
  .post('/seen', async (c) => {
    await markNotificationsSeen(c.var.tx, c.var.user.id)
    return c.json({ ok: true as const })
  })
