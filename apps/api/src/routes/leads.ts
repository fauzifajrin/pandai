import {
  addLeadNote,
  attachLeadFile,
  createLead,
  deleteLead,
  detachLeadFile,
  getLead,
  leadCustomer,
  leadFileInput,
  leadInput,
  leadListQuery,
  leadNoteInput,
  leadStageInput,
  listLeads,
  setLeadStage,
  updateLead,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const edit = requirePermission('leads.edit')

export const leads = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', requirePermission('leads.view'), zValidator('query', leadListQuery), async (c) =>
    c.json(await listLeads(c.var.tx, c.req.valid('query'))),
  )
  .get('/:id', requirePermission('leads.view'), idParam, async (c) =>
    c.json(await getLead(c.var.tx, c.req.valid('param').id)),
  )
  .post('/', edit, zValidator('json', leadInput), async (c) =>
    c.json(
      await createLead(c.var.tx, c.req.valid('json'), {
        tenantId: c.var.tenantId,
        actor: { userId: c.var.user.id, name: c.var.user.name },
      }),
      201,
    ),
  )
  .put('/:id', edit, idParam, zValidator('json', leadInput), async (c) =>
    c.json(
      await updateLead(c.var.tx, c.req.valid('param').id, c.req.valid('json'), {
        tenantId: c.var.tenantId,
      }),
    ),
  )
  .post('/:id/stage', edit, idParam, zValidator('json', leadStageInput), async (c) =>
    c.json(
      await setLeadStage(c.var.tx, c.req.valid('param').id, c.req.valid('json'), {
        userId: c.var.user.id,
        name: c.var.user.name,
      }),
    ),
  )
  .post('/:id/notes', edit, idParam, zValidator('json', leadNoteInput), async (c) =>
    c.json(
      await addLeadNote(c.var.tx, c.req.valid('param').id, c.req.valid('json'), {
        userId: c.var.user.id,
        name: c.var.user.name,
      }),
    ),
  )
  // Turns the lead into a customer, so a quote can be addressed to it.
  .post('/:id/customer', edit, requirePermission('customers.edit'), idParam, async (c) =>
    c.json(await leadCustomer(c.var.tx, c.req.valid('param').id)),
  )
  .post('/:id/files', edit, idParam, zValidator('json', leadFileInput), async (c) =>
    c.json(await attachLeadFile(c.var.tx, c.req.valid('param').id, c.req.valid('json').fileId)),
  )
  .delete(
    '/:id/files/:fileId',
    edit,
    zValidator('param', z.object({ id: z.uuid(), fileId: z.uuid() })),
    async (c) => {
      const { id, fileId } = c.req.valid('param')
      return c.json(await detachLeadFile(c.var.tx, id, fileId))
    },
  )
  .delete('/:id', edit, idParam, async (c) => {
    await deleteLead(c.var.tx, c.req.valid('param').id)
    return c.body(null, 204)
  })
