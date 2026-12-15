import { queryOptions, useQuery } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import { useCan } from './me'

export const customersQuery = queryOptions({
  queryKey: ['customers'],
  queryFn: async () => (await ok(client.api.customers.$get())).json(),
})

export type Customer = InferResponseType<typeof client.api.customers.$get, 200>[number]

/** A customer's name for a filter whose rows no longer show it (e.g. after a reload on an empty tab). */
export function useCustomerName(id: string | undefined) {
  const can = useCan()
  const { data } = useQuery({ ...customersQuery, enabled: Boolean(id) && can('customers.view') })
  return id ? data?.find((c) => c.id === id)?.name : undefined
}
