import {
  cancelPurchase,
  createPurchase,
  deletePurchase,
  deletePurchaseReceipt,
  getPurchase,
  listPurchases,
  orderPurchase,
  payPurchase,
  purchaseCancelInput,
  purchaseDefaults,
  purchaseInput,
  purchaseListQuery,
  purchasePaymentInput,
  purchaseReceiveInput,
  receivePurchase,
  updatePurchase,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod'
import { requirePermission, requireTenant } from '../middleware/tenant'
import { pdfResponse, purchaseFile } from '../pdf'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const receiptParam = zValidator('param', z.object({ id: z.uuid(), receiptId: z.uuid() }))
const view = requirePermission('purchases.view')
const edit = requirePermission('purchases.edit')
const actor = (c: Context<AppEnv>) => ({ userId: c.var.user.id, name: c.var.user.name })

export const purchases = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, zValidator('query', purchaseListQuery), async (c) =>
    c.json(await listPurchases(c.var.tx, c.req.valid('query'))),
  )
  .get('/defaults', edit, async (c) => c.json(await purchaseDefaults(c.var.tx)))
  .post('/', edit, zValidator('json', purchaseInput), async (c) =>
    c.json(await createPurchase(c.var.tx, c.req.valid('json'), actor(c)), 201),
  )
  .get('/:id/pdf', view, idParam, async (c) =>
    pdfResponse(await purchaseFile(c.var.tx, c.req.valid('param').id)),
  )
  .get('/:id', view, idParam, async (c) =>
    c.json(await getPurchase(c.var.tx, c.req.valid('param').id)),
  )
  .put('/:id', edit, idParam, zValidator('json', purchaseInput), async (c) =>
    c.json(await updatePurchase(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deletePurchase(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/:id/order', edit, idParam, async (c) =>
    c.json(await orderPurchase(c.var.tx, c.req.valid('param').id)),
  )
  .post('/:id/cancel', edit, idParam, zValidator('json', purchaseCancelInput), async (c) =>
    c.json(
      await cancelPurchase(c.var.tx, c.req.valid('param').id, c.req.valid('json').reason ?? null),
    ),
  )
  .post('/:id/receipts', edit, idParam, zValidator('json', purchaseReceiveInput), async (c) =>
    c.json(
      await receivePurchase(c.var.tx, c.req.valid('param').id, c.req.valid('json'), actor(c)),
      201,
    ),
  )
  .delete('/:id/receipts/:receiptId', edit, receiptParam, async (c) => {
    const { id, receiptId } = c.req.valid('param')
    return c.json(await deletePurchaseReceipt(c.var.tx, id, receiptId))
  })
  // Paying moves money out of Kas, so it also needs the right to record spending.
  .post(
    '/:id/payments',
    edit,
    requirePermission('cash.edit'),
    idParam,
    zValidator('json', purchasePaymentInput),
    async (c) =>
      c.json(
        await payPurchase(c.var.tx, c.req.valid('param').id, c.req.valid('json'), actor(c)),
        201,
      ),
  )
