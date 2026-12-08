import {
  createProject,
  getProject,
  hideProjectValue,
  listProjects,
  type ProjectDetail,
  projectCashSummary,
  projectDefaults,
  projectInput,
  projectListQuery,
  projectStatusInput,
  setProjectStatus,
  updateProject,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const view = requirePermission('projects.view')
const edit = requirePermission('projects.edit')

/** Field staff see the work, not the money. */
const shown = (c: Context<AppEnv>, detail: ProjectDetail) =>
  allowed(c, 'projects.value') ? detail : hideProjectValue(detail)

export const projects = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', view, zValidator('query', projectListQuery), async (c) =>
    c.json(
      await listProjects(c.var.tx, c.req.valid('query'), {
        showValue: allowed(c, 'projects.value'),
      }),
    ),
  )
  .get(
    '/defaults',
    edit,
    zValidator('query', z.object({ quote: z.uuid().optional() })),
    async (c) => c.json(await projectDefaults(c.var.tx, { quoteId: c.req.valid('query').quote })),
  )
  .get('/:id', view, idParam, async (c) =>
    c.json(shown(c, await getProject(c.var.tx, c.req.valid('param').id))),
  )
  // Money spent on and received for the project, from the cash book.
  .get(
    '/:id/cash',
    requirePermission('projects.value'),
    requirePermission('cash.view'),
    idParam,
    async (c) => c.json(await projectCashSummary(c.var.tx, c.req.valid('param').id)),
  )
  .post('/', edit, zValidator('json', projectInput), async (c) =>
    c.json(
      await createProject(c.var.tx, c.req.valid('json'), {
        userId: c.var.user.id,
        name: c.var.user.name,
      }),
      201,
    ),
  )
  .put('/:id', edit, idParam, zValidator('json', projectInput), async (c) =>
    c.json(await updateProject(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .post(
    '/:id/status',
    requirePermission('projects.progress'),
    idParam,
    zValidator('json', projectStatusInput),
    async (c) =>
      c.json(
        shown(
          c,
          await setProjectStatus(
            c.var.tx,
            c.req.valid('param').id,
            c.req.valid('json'),
            { userId: c.var.user.id, name: c.var.user.name },
            { canCancel: allowed(c, 'projects.edit') },
          ),
        ),
      ),
  )
