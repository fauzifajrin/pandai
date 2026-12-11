import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const dashboardQuery = queryOptions({
  queryKey: ['dashboard'],
  queryFn: async () => (await ok(client.api.dashboard.$get())).json(),
  staleTime: 30_000,
})

export type DashboardPeriod = '6' | '12'

/** Trends for the last 6 or 12 months; the previous period stays on screen while the next loads. */
export const dashboardTrendQuery = (months: DashboardPeriod) =>
  queryOptions({
    queryKey: ['dashboard', 'trend', months],
    queryFn: async () => (await ok(client.api.dashboard.trend.$get({ query: { months } }))).json(),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })

export type Dashboard = InferResponseType<typeof client.api.dashboard.$get, 200>
export type DashboardTrend = InferResponseType<typeof client.api.dashboard.trend.$get, 200>
export type ProfitRow = NonNullable<Dashboard['profit']>[number]
