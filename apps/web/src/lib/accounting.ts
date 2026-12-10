import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const journalQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ['accounting', 'journal', from, to],
    queryFn: async () =>
      (await ok(client.api.accounting.journal.$get({ query: { from, to } }))).json(),
  })

export const ledgerSetupQuery = queryOptions({
  queryKey: ['accounting', 'accounts'],
  queryFn: async () => (await ok(client.api.accounting.accounts.$get())).json(),
})

export type Journal = InferResponseType<typeof client.api.accounting.journal.$get, 200>
export type LedgerSetup = InferResponseType<typeof client.api.accounting.accounts.$get, 200>
