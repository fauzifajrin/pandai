import {
  assetInput,
  assetMeterInput,
  assetMoveInput,
  assetScheduleInput,
  assetServiceInput,
  createAsset,
  createAssetSchedule,
  DomainError,
  deleteAsset,
  deleteAssetSchedule,
  deleteAssetService,
  getAsset,
  listAssets,
  moveAsset,
  projectAssets,
  recordAssetMeter,
  recordAssetService,
  undoAssetMove,
  updateAsset,
  updateAssetSchedule,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const childParam = zValidator('param', z.object({ id: z.uuid(), childId: z.uuid() }))
const view = requirePermission('assets.view')
const edit = requirePermission('assets.edit')
const actor = (c: Context<AppEnv>) => ({ userId: c.var.user.id })
// Purchase prices and service costs are money; field staff see the equipment, not what it cost.
const showValue = (c: Context<AppEnv>) => ({ showValue: allowed(c, 'cash.view') })
const detail = (c: Context<AppEnv>, id: string) => getAsset(c.var.tx, id, showValue(c))

export const assets = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, async (c) => c.json(await listAssets(c.var.tx, showValue(c))))
  .post('/', edit, zValidator('json', assetInput), async (c) => {
    const { id } = await createAsset(c.var.tx, c.req.valid('json'), actor(c))
    return c.json(await detail(c, id), 201)
  })
  // On the project page: the equipment out at the project now.
  .get('/project/:id', requirePermission('projects.view'), idParam, async (c) =>
    c.json(await projectAssets(c.var.tx, c.req.valid('param').id)),
  )
  .get('/:id', view, idParam, async (c) => c.json(await detail(c, c.req.valid('param').id)))
  .put('/:id', edit, idParam, zValidator('json', assetInput), async (c) => {
    const { id } = c.req.valid('param')
    // Without the money view the price isn't shown, so it isn't overwritten either.
    await updateAsset(c.var.tx, id, c.req.valid('json'), { keepPrice: !allowed(c, 'cash.view') })
    return c.json(await detail(c, id))
  })
  .delete('/:id', edit, idParam, async (c) => {
    await deleteAsset(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/:id/moves', edit, idParam, zValidator('json', assetMoveInput), async (c) => {
    const { id } = c.req.valid('param')
    await moveAsset(c.var.tx, id, c.req.valid('json'), actor(c))
    return c.json(await detail(c, id), 201)
  })
  .delete('/:id/moves/:childId', edit, childParam, async (c) => {
    const { id, childId } = c.req.valid('param')
    await undoAssetMove(c.var.tx, id, childId)
    return c.json(await detail(c, id))
  })
  .post('/:id/meter', edit, idParam, zValidator('json', assetMeterInput), async (c) => {
    const { id } = c.req.valid('param')
    await recordAssetMeter(c.var.tx, id, c.req.valid('json'))
    return c.json(await detail(c, id))
  })
  .post('/:id/schedules', edit, idParam, zValidator('json', assetScheduleInput), async (c) => {
    const { id } = c.req.valid('param')
    await createAssetSchedule(c.var.tx, id, c.req.valid('json'))
    return c.json(await detail(c, id), 201)
  })
  .put(
    '/:id/schedules/:childId',
    edit,
    childParam,
    zValidator('json', assetScheduleInput),
    async (c) => {
      const { id, childId } = c.req.valid('param')
      await updateAssetSchedule(c.var.tx, id, childId, c.req.valid('json'))
      return c.json(await detail(c, id))
    },
  )
  .delete('/:id/schedules/:childId', edit, childParam, async (c) => {
    const { id, childId } = c.req.valid('param')
    await deleteAssetSchedule(c.var.tx, id, childId)
    return c.json(await detail(c, id))
  })
  .post('/:id/services', edit, idParam, zValidator('json', assetServiceInput), async (c) => {
    const { id } = c.req.valid('param')
    const data = c.req.valid('json')
    if (!allowed(c, 'cash.view')) {
      // Costs aren't theirs to see, so they aren't theirs to record either.
      data.cost = null
      data.pay = null
    } else if (data.pay && !allowed(c, 'cash.edit')) {
      throw new DomainError('forbidden', 'Mencatat pengeluaran kas butuh akses edit kas')
    }
    await recordAssetService(c.var.tx, id, data, actor(c))
    return c.json(await detail(c, id), 201)
  })
  .delete('/:id/services/:childId', edit, childParam, async (c) => {
    const { id, childId } = c.req.valid('param')
    await deleteAssetService(c.var.tx, id, childId, { canEditCash: allowed(c, 'cash.edit') })
    return c.json(await detail(c, id))
  })
