import {
  bastDefaults,
  bastInput,
  bastStatuses,
  bastStatusInput,
  createBast,
  createDeliveryOrder,
  deleteBast,
  deleteDeliveryOrder,
  deliveryDefaults,
  deliveryDefaultsQuery,
  deliveryOrderInput,
  deliveryStatusInput,
  getBast,
  getDeliveryOrder,
  handoverListQuery,
  listBasts,
  listDeliveryOrders,
  projectHandovers,
  setBastStatus,
  setDeliveryStatus,
  updateBast,
  updateDeliveryOrder,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { requireFeature, requirePermission, requireTenant } from '../middleware/tenant'
import { bastFile, deliveryFile, pdfResponse } from '../pdf'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
// Surat jalan and BAST carry no prices, so anyone who sees projects may read them.
const view = requirePermission('projects.view')
const edit = requirePermission('documents.edit')
const actor = (c: Context<AppEnv>) => ({ userId: c.var.user.id, name: c.var.user.name })

/** Surat jalan. */
export const deliveries = new Hono<AppEnv>()
  .use(requireTenant)
  .use(requireFeature('handovers'))
  .get('/', view, zValidator('query', handoverListQuery), async (c) =>
    c.json(await listDeliveryOrders(c.var.tx, c.req.valid('query'))),
  )
  .get('/defaults', edit, zValidator('query', deliveryDefaultsQuery), async (c) =>
    c.json(await deliveryDefaults(c.var.tx, c.req.valid('query').project)),
  )
  .get('/project/:id', view, idParam, async (c) =>
    c.json(await projectHandovers(c.var.tx, c.req.valid('param').id)),
  )
  .post('/', edit, zValidator('json', deliveryOrderInput), async (c) =>
    c.json(await createDeliveryOrder(c.var.tx, c.req.valid('json'), actor(c)), 201),
  )
  .get('/:id/pdf', view, idParam, async (c) =>
    pdfResponse(await deliveryFile(c.var.tx, c.req.valid('param').id)),
  )
  .get('/:id', view, idParam, async (c) =>
    c.json(await getDeliveryOrder(c.var.tx, c.req.valid('param').id)),
  )
  .put('/:id', edit, idParam, zValidator('json', deliveryOrderInput), async (c) =>
    c.json(await updateDeliveryOrder(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteDeliveryOrder(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/:id/status', edit, idParam, zValidator('json', deliveryStatusInput), async (c) =>
    c.json(
      await setDeliveryStatus(c.var.tx, c.req.valid('param').id, c.req.valid('json'), actor(c)),
    ),
  )

const bastListQuery = handoverListQuery.extend({ status: z.enum(bastStatuses).optional() })

export const basts = new Hono<AppEnv>()
  .use(requireTenant)
  .use(requireFeature('handovers'))
  .get('/', view, zValidator('query', bastListQuery), async (c) =>
    c.json(await listBasts(c.var.tx, c.req.valid('query'))),
  )
  .get('/defaults', edit, zValidator('query', deliveryDefaultsQuery), async (c) =>
    c.json(await bastDefaults(c.var.tx, c.req.valid('query').project)),
  )
  .post('/', edit, zValidator('json', bastInput), async (c) =>
    c.json(await createBast(c.var.tx, c.req.valid('json'), actor(c)), 201),
  )
  .get('/:id/pdf', view, idParam, async (c) =>
    pdfResponse(await bastFile(c.var.tx, c.req.valid('param').id)),
  )
  .get('/:id', view, idParam, async (c) => c.json(await getBast(c.var.tx, c.req.valid('param').id)))
  .put('/:id', edit, idParam, zValidator('json', bastInput), async (c) =>
    c.json(await updateBast(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteBast(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/:id/status', edit, idParam, zValidator('json', bastStatusInput), async (c) =>
    c.json(await setBastStatus(c.var.tx, c.req.valid('param').id, c.req.valid('json'), actor(c))),
  )
