import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const dashboardQuery = queryOptions({
  queryKey: ['dashboard'],
  queryFn: async () => (await ok(client.api.dashboard.$get())).json(),
  staleTime: 30_000,
})

export type Dashboard = InferResponseType<typeof client.api.dashboard.$get, 200>
export type ProfitRow = NonNullable<Dashboard['profit']>[number]
