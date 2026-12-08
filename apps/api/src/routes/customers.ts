import {
  createCustomer,
  customerInput,
  deleteCustomer,
  listCustomers,
  updateCustomer,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const edit = requirePermission('customers.edit')

export const customers = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', requirePermission('customers.view'), async (c) => c.json(await listCustomers(c.var.tx)))
  .post('/', edit, zValidator('json', customerInput), async (c) =>
    c.json(await createCustomer(c.var.tx, c.req.valid('json')), 201),
  )
  .put('/:id', edit, idParam, zValidator('json', customerInput), async (c) =>
    c.json(await updateCustomer(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteCustomer(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
