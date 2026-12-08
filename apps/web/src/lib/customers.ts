import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'

export const customersQuery = queryOptions({
  queryKey: ['customers'],
  queryFn: async () => (await ok(client.api.customers.$get())).json(),
})
