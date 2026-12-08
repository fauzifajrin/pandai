import { createCustomer, customerInput, listCustomers } from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

export const customers = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', requirePermission('customers.view'), async (c) => c.json(await listCustomers(c.var.tx)))
  .post('/', requirePermission('customers.edit'), zValidator('json', customerInput), async (c) =>
    c.json(await createCustomer(c.var.tx, c.req.valid('json')), 201),
  )
