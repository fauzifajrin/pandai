import {
  createOffcut,
  createStockItem,
  deleteOffcut,
  deleteStockItem,
  deleteStockMovement,
  getStockItem,
  listOffcuts,
  listStock,
  moveStock,
  offcutInput,
  offcutListQuery,
  offcutStatusInput,
  projectStockUsage,
  setOffcutStatus,
  stockItemCreateInput,
  stockItemInput,
  stockMoveInput,
  updateOffcut,
  updateStockItem,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const movementParam = zValidator('param', z.object({ id: z.uuid(), movementId: z.uuid() }))
const view = requirePermission('stock.view')
const edit = requirePermission('stock.edit')
const actor = (c: Context<AppEnv>) => ({ userId: c.var.user.id })
// Field staff take material out but don't see what it cost.
const showValue = (c: Context<AppEnv>) => ({ showValue: allowed(c, 'projects.value') })

export const stock = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, async (c) => c.json(await listStock(c.var.tx, showValue(c))))
  .post('/', edit, zValidator('json', stockItemCreateInput), async (c) => {
    const { id } = await createStockItem(c.var.tx, c.req.valid('json'), actor(c))
    return c.json(await getStockItem(c.var.tx, id, showValue(c)), 201)
  })
  .get('/offcuts', view, zValidator('query', offcutListQuery), async (c) =>
    c.json(await listOffcuts(c.var.tx, c.req.valid('query'))),
  )
  .post('/offcuts', edit, zValidator('json', offcutInput), async (c) =>
    c.json(await createOffcut(c.var.tx, c.req.valid('json'), actor(c)), 201),
  )
  .put('/offcuts/:id', edit, idParam, zValidator('json', offcutInput), async (c) => {
    await updateOffcut(c.var.tx, c.req.valid('param').id, c.req.valid('json'))
    return c.body(null, 204)
  })
  .post('/offcuts/:id/status', edit, idParam, zValidator('json', offcutStatusInput), async (c) => {
    await setOffcutStatus(c.var.tx, c.req.valid('param').id, c.req.valid('json'))
    return c.body(null, 204)
  })
  .delete('/offcuts/:id', edit, idParam, async (c) => {
    await deleteOffcut(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  // On the project page: what the project took from the warehouse.
  .get('/project/:id', requirePermission('projects.view'), idParam, async (c) =>
    c.json(await projectStockUsage(c.var.tx, c.req.valid('param').id, showValue(c))),
  )
  .get('/:id', view, idParam, async (c) =>
    c.json(await getStockItem(c.var.tx, c.req.valid('param').id, showValue(c))),
  )
  .put('/:id', edit, idParam, zValidator('json', stockItemInput), async (c) => {
    const { id } = c.req.valid('param')
    await updateStockItem(c.var.tx, id, c.req.valid('json'))
    return c.json(await getStockItem(c.var.tx, id, showValue(c)))
  })
  .delete('/:id', edit, idParam, async (c) => {
    await deleteStockItem(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/:id/movements', edit, idParam, zValidator('json', stockMoveInput), async (c) => {
    const { id } = c.req.valid('param')
    await moveStock(c.var.tx, id, c.req.valid('json'), actor(c))
    return c.json(await getStockItem(c.var.tx, id, showValue(c)), 201)
  })
  .delete('/:id/movements/:movementId', edit, movementParam, async (c) => {
    const { id, movementId } = c.req.valid('param')
    await deleteStockMovement(c.var.tx, id, movementId)
    return c.json(await getStockItem(c.var.tx, id, showValue(c)))
  })
