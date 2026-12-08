import {
  createInvoice,
  deleteInvoice,
  deleteInvoicePayment,
  getInvoice,
  invoiceAging,
  invoiceDefaults,
  invoiceDefaultsQuery,
  invoiceInput,
  invoiceListQuery,
  invoicePaymentInput,
  invoiceStatusInput,
  listInvoices,
  paymentDefaults,
  projectBilling,
  recordInvoicePayment,
  setInvoiceStatus,
  setTaxInvoice,
  taxInvoiceInput,
  updateInvoice,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { requirePermission, requireTenant } from '../middleware/tenant'
import { invoiceFile, pdfResponse, receiptFile } from '../pdf'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const paymentParam = zValidator('param', z.object({ id: z.uuid(), paymentId: z.uuid() }))
const view = requirePermission('invoices.view')
const edit = requirePermission('invoices.edit')

export const invoices = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, zValidator('query', invoiceListQuery), async (c) =>
    c.json(await listInvoices(c.var.tx, c.req.valid('query'))),
  )
  .get('/aging', view, async (c) => c.json(await invoiceAging(c.var.tx)))
  .get('/defaults', edit, zValidator('query', invoiceDefaultsQuery), async (c) =>
    c.json(await invoiceDefaults(c.var.tx, c.req.valid('query'))),
  )
  .get('/project/:id', view, requirePermission('projects.value'), idParam, async (c) =>
    c.json(await projectBilling(c.var.tx, c.req.valid('param').id)),
  )
  .post('/', edit, zValidator('json', invoiceInput), async (c) =>
    c.json(await createInvoice(c.var.tx, c.req.valid('json'), { userId: c.var.user.id }), 201),
  )
  .get('/:id/pdf', view, idParam, async (c) =>
    pdfResponse(await invoiceFile(c.var.tx, c.req.valid('param').id)),
  )
  .get('/:id/payments/:paymentId/pdf', view, paymentParam, async (c) => {
    const { id, paymentId } = c.req.valid('param')
    return pdfResponse(await receiptFile(c.var.tx, id, paymentId))
  })
  .get('/:id', view, idParam, async (c) =>
    c.json(await getInvoice(c.var.tx, c.req.valid('param').id)),
  )
  .put('/:id', edit, idParam, zValidator('json', invoiceInput), async (c) =>
    c.json(await updateInvoice(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteInvoice(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
  .post('/:id/status', edit, idParam, zValidator('json', invoiceStatusInput), async (c) =>
    c.json(await setInvoiceStatus(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .put('/:id/tax-invoice', edit, idParam, zValidator('json', taxInvoiceInput), async (c) =>
    c.json(await setTaxInvoice(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .get('/:id/payments/defaults', edit, idParam, async (c) =>
    c.json(await paymentDefaults(c.var.tx, c.req.valid('param').id)),
  )
  .post('/:id/payments', edit, idParam, zValidator('json', invoicePaymentInput), async (c) =>
    c.json(
      await recordInvoicePayment(c.var.tx, c.req.valid('param').id, c.req.valid('json'), {
        userId: c.var.user.id,
      }),
      201,
    ),
  )
  .delete('/:id/payments/:paymentId', edit, paymentParam, async (c) => {
    const { id, paymentId } = c.req.valid('param')
    return c.json(await deleteInvoicePayment(c.var.tx, id, paymentId))
  })
