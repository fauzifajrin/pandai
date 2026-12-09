import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const fieldProjectsQuery = queryOptions({
  queryKey: ['field', 'projects'],
  queryFn: async () => (await ok(client.api.field.projects.$get())).json(),
})

export const projectUpdatesQuery = (id: string) =>
  queryOptions({
    queryKey: ['field', 'updates', id],
    queryFn: async () =>
      (await ok(client.api.field.projects[':id'].updates.$get({ param: { id } }))).json(),
  })

export type FieldProject = InferResponseType<typeof client.api.field.projects.$get, 200>[number]
export type ProjectUpdate = InferResponseType<
  (typeof client.api.field.projects)[':id']['updates']['$get'],
  200
>[number]
