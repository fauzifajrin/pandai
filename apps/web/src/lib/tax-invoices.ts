import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'

export const taxInvoicesQuery = (month?: string) =>
  queryOptions({
    queryKey: ['tax-invoices', month ?? 'current'],
    queryFn: async () =>
      (await ok(client.api['tax-invoices'].$get({ query: month ? { month } : {} }))).json(),
  })

export type TaxPeriod = Awaited<
  ReturnType<NonNullable<ReturnType<typeof taxInvoicesQuery>['queryFn']>>
>
export type TaxRow = TaxPeriod['rows'][number]
