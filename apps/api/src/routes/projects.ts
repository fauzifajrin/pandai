import {
  createProject,
  getProject,
  listProjects,
  projectDefaults,
  projectInput,
  projectListQuery,
  projectStatusInput,
  setProjectStatus,
  updateProject,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'
import { requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))

export const projects = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/', zValidator('query', projectListQuery), async (c) =>
    c.json(await listProjects(c.var.tx, c.req.valid('query'))),
  )
  .get('/defaults', zValidator('query', z.object({ quote: z.uuid().optional() })), async (c) =>
    c.json(await projectDefaults(c.var.tx, { quoteId: c.req.valid('query').quote })),
  )
  .get('/:id', idParam, async (c) => c.json(await getProject(c.var.tx, c.req.valid('param').id)))
  .post('/', zValidator('json', projectInput), async (c) =>
    c.json(
      await createProject(c.var.tx, c.req.valid('json'), {
        userId: c.var.user.id,
        name: c.var.user.name,
      }),
      201,
    ),
  )
  .put('/:id', idParam, zValidator('json', projectInput), async (c) =>
    c.json(await updateProject(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .post('/:id/status', idParam, zValidator('json', projectStatusInput), async (c) =>
    c.json(
      await setProjectStatus(c.var.tx, c.req.valid('param').id, c.req.valid('json'), {
        userId: c.var.user.id,
        name: c.var.user.name,
      }),
    ),
  )
