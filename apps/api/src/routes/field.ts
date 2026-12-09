import {
  createProjectUpdate,
  deleteProjectUpdate,
  fieldProjects,
  listProjectUpdates,
  projectUpdateInput,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const updateParam = zValidator('param', z.object({ id: z.uuid(), updateId: z.uuid() }))
const report = requirePermission('projects.progress')

/** Progress reports from the site or workshop, sent from a phone. */
export const field = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/projects', requirePermission('projects.view'), async (c) =>
    c.json(await fieldProjects(c.var.tx)),
  )
  .get('/projects/:id/updates', requirePermission('projects.view'), idParam, async (c) =>
    c.json(await listProjectUpdates(c.var.tx, c.req.valid('param').id)),
  )
  .post(
    '/projects/:id/updates',
    report,
    idParam,
    zValidator('json', projectUpdateInput),
    async (c) => {
      const { id } = c.req.valid('param')
      await createProjectUpdate(c.var.tx, id, c.req.valid('json'), {
        userId: c.var.user.id,
        name: c.var.user.name,
      })
      return c.json(await listProjectUpdates(c.var.tx, id), 201)
    },
  )
  .delete('/projects/:id/updates/:updateId', report, updateParam, async (c) => {
    const { id, updateId } = c.req.valid('param')
    await deleteProjectUpdate(c.var.tx, id, updateId, {
      userId: c.var.user.id,
      canManage: allowed(c, 'projects.edit'),
    })
    return c.json(await listProjectUpdates(c.var.tx, id))
  })
