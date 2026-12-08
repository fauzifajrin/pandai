import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const customersQuery = queryOptions({
  queryKey: ['customers'],
  queryFn: async () => (await ok(client.api.customers.$get())).json(),
})

export type Customer = InferResponseType<typeof client.api.customers.$get, 200>[number]
