import {
  createVendor,
  deleteVendor,
  listVendors,
  updateVendor,
  vendorInput,
  vendorOptions,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const edit = requirePermission('vendors.edit')

export const vendors = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', requirePermission('vendors.view'), async (c) => c.json(await listVendors(c.var.tx)))
  // Names only, for the vendor picker of whoever records spending.
  .get('/options', requirePermission('vendors.view', 'cash.record', 'cash.edit'), async (c) =>
    c.json(await vendorOptions(c.var.tx)),
  )
  .post('/', edit, zValidator('json', vendorInput), async (c) =>
    c.json(await createVendor(c.var.tx, c.req.valid('json')), 201),
  )
  .put('/:id', edit, idParam, zValidator('json', vendorInput), async (c) =>
    c.json(await updateVendor(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteVendor(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
