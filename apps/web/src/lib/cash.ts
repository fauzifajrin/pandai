import type { CashListQuery } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const cashAccountsQuery = queryOptions({
  queryKey: ['cash', 'accounts'],
  queryFn: async () => (await ok(client.api.cash.accounts.$get())).json(),
})

export const cashCategoriesQuery = queryOptions({
  queryKey: ['cash', 'categories'],
  queryFn: async () => (await ok(client.api.cash.categories.$get())).json(),
})

/** Running projects to allocate a cost to. */
export const cashProjectsQuery = queryOptions({
  queryKey: ['cash', 'projects'],
  queryFn: async () => (await ok(client.api.cash.projects.$get())).json(),
})

export const cashBookQuery = (query: Partial<CashListQuery>) =>
  queryOptions({
    queryKey: ['cash', 'book', query],
    queryFn: async () => (await ok(client.api.cash.transactions.$get({ query }))).json(),
  })

export const cashTransactionQuery = (id: string) =>
  queryOptions({
    queryKey: ['cash', 'transaction', id],
    queryFn: async () =>
      (await ok(client.api.cash.transactions[':id'].$get({ param: { id } }))).json(),
  })

export const cashImportsQuery = queryOptions({
  queryKey: ['cash', 'imports'],
  queryFn: async () => (await ok(client.api.cash.imports.$get())).json(),
})

export const projectCashQuery = (id: string) =>
  queryOptions({
    queryKey: ['cash', 'project', id],
    queryFn: async () => (await ok(client.api.projects[':id'].cash.$get({ param: { id } }))).json(),
  })

export type CashBook = InferResponseType<typeof client.api.cash.transactions.$get, 200>

const short = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** "3 Des" */
export const shortDate = (isoDate: string) => short.format(new Date(`${isoDate}T00:00:00Z`))
