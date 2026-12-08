import { auditQuery, listAudit } from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

export const audit = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', requirePermission('audit.view'), zValidator('query', auditQuery), async (c) =>
    c.json(await listAudit(c.var.tx, c.req.valid('query'))),
  )
