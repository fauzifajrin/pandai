import {
  createEstimate,
  createEstimateVersion,
  createMaterial,
  createQuoteFromEstimate,
  createServiceRate,
  deleteEstimate,
  deleteEstimateTemplate,
  deleteMaterial,
  deleteServiceRate,
  estimateCreateInput,
  estimateInput,
  estimateListQuery,
  estimateNewVersionInput,
  estimateQuoteInput,
  estimateTemplateFromInput,
  estimateTemplateInput,
  estimateVersionQuery,
  getEstimate,
  listEstimates,
  listEstimateTemplates,
  listMaterials,
  listServiceRates,
  materialInput,
  materialPricesInput,
  projectBudget,
  saveEstimateTemplate,
  serviceRateInput,
  serviceRatePricesInput,
  updateEstimate,
  updateEstimateTemplate,
  updateMaterial,
  updateMaterialPrices,
  updateServiceRate,
  updateServiceRatePrices,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const view = requirePermission('costing.view')
const edit = requirePermission('costing.edit')
const actor = (c: Context<AppEnv>) => ({ userId: c.var.user.id, name: c.var.user.name })

/** The material catalog with prices. */
export const materials = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, async (c) => c.json(await listMaterials(c.var.tx)))
  .post('/', edit, zValidator('json', materialInput), async (c) =>
    c.json(await createMaterial(c.var.tx, c.req.valid('json')), 201),
  )
  .put('/prices', edit, zValidator('json', materialPricesInput), async (c) =>
    c.json(await updateMaterialPrices(c.var.tx, c.req.valid('json'))),
  )
  .put('/:id', edit, idParam, zValidator('json', materialInput), async (c) =>
    c.json(await updateMaterial(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteMaterial(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })

/** Labor, subcontract and transport rates, picked on estimate lines. */
export const serviceRates = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, async (c) => c.json(await listServiceRates(c.var.tx)))
  .post('/', edit, zValidator('json', serviceRateInput), async (c) =>
    c.json(await createServiceRate(c.var.tx, c.req.valid('json')), 201),
  )
  .put('/prices', edit, zValidator('json', serviceRatePricesInput), async (c) =>
    c.json(await updateServiceRatePrices(c.var.tx, c.req.valid('json'))),
  )
  .put('/:id', edit, idParam, zValidator('json', serviceRateInput), async (c) =>
    c.json(await updateServiceRate(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteServiceRate(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })

/** HPP estimates. */
export const estimates = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, zValidator('query', estimateListQuery), async (c) =>
    c.json(await listEstimates(c.var.tx, c.req.valid('query'))),
  )
  .get('/project/:id', view, idParam, async (c) =>
    c.json({ budget: await projectBudget(c.var.tx, c.req.valid('param').id) }),
  )
  .post('/', edit, zValidator('json', estimateCreateInput), async (c) =>
    c.json(await createEstimate(c.var.tx, c.req.valid('json'), actor(c)), 201),
  )
  .get('/:id', view, idParam, zValidator('query', estimateVersionQuery), async (c) =>
    c.json(await getEstimate(c.var.tx, c.req.valid('param').id, c.req.valid('query'))),
  )
  .put('/:id', edit, idParam, zValidator('json', estimateInput), async (c) =>
    c.json(await updateEstimate(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteEstimate(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/:id/versions', edit, idParam, zValidator('json', estimateNewVersionInput), async (c) =>
    c.json(
      await createEstimateVersion(c.var.tx, c.req.valid('param').id, c.req.valid('json'), actor(c)),
      201,
    ),
  )
  .post(
    '/:id/quote',
    edit,
    requirePermission('quotes.edit'),
    idParam,
    zValidator('json', estimateQuoteInput),
    async (c) =>
      c.json(
        await createQuoteFromEstimate(
          c.var.tx,
          c.req.valid('param').id,
          c.req.valid('json'),
          actor(c),
        ),
        201,
      ),
  )
  .post('/:id/template', edit, idParam, zValidator('json', estimateTemplateFromInput), async (c) =>
    c.json(
      await saveEstimateTemplate(c.var.tx, c.req.valid('param').id, c.req.valid('json'), actor(c)),
      201,
    ),
  )

/** Saved starting points per kind of job. */
export const estimateTemplates = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, async (c) => c.json(await listEstimateTemplates(c.var.tx)))
  .put('/:id', edit, idParam, zValidator('json', estimateTemplateInput), async (c) =>
    c.json(await updateEstimateTemplate(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteEstimateTemplate(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
