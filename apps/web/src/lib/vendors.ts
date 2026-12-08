import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const vendorsQuery = queryOptions({
  queryKey: ['vendors', 'list'],
  queryFn: async () => (await ok(client.api.vendors.$get())).json(),
})

/** Names only, for the picker on cash expenses. */
export const vendorOptionsQuery = queryOptions({
  queryKey: ['vendors', 'options'],
  queryFn: async () => (await ok(client.api.vendors.options.$get())).json(),
})

export type Vendor = InferResponseType<typeof client.api.vendors.$get, 200>[number]
export type VendorOption = InferResponseType<typeof client.api.vendors.options.$get, 200>[number]
