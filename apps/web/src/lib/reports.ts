import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export type ReportPeriod = 'month' | 'quarter' | 'year'

/** The reports page for one period; the previous period stays on screen while the next loads. */
export const reportQuery = (period: ReportPeriod) =>
  queryOptions({
    queryKey: ['reports', period],
    queryFn: async () => (await ok(client.api.reports.$get({ query: { period } }))).json(),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })

export type Report = InferResponseType<typeof client.api.reports.$get, 200>
export type SalesReport = NonNullable<Report['sales']>
export type MoneyReport = NonNullable<Report['money']>
export type ProjectReport = NonNullable<Report['projects']>
