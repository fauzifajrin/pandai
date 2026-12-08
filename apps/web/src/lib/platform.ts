import {
  type BillingCycle,
  cycleLabel,
  type PlanKey,
  plans,
  type SubscriptionPhase,
} from '@fabrikasi/core/plans'
import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'

/** Whether the signed-in user runs the platform. */
export const platformMeQuery = queryOptions({
  queryKey: ['platform', 'me'],
  queryFn: async () => (await ok(client.api.platform.me.$get())).json(),
  staleTime: 5 * 60_000,
})

export const platformTenantsQuery = queryOptions({
  queryKey: ['platform', 'tenants'],
  queryFn: async () => (await ok(client.api.platform.tenants.$get())).json(),
})

export const platformTenantQuery = (id: string) =>
  queryOptions({
    queryKey: ['platform', 'tenants', id],
    queryFn: async () =>
      (await ok(client.api.platform.tenants[':id'].$get({ param: { id } }))).json(),
  })

export type PlatformTenantRow = Awaited<
  ReturnType<NonNullable<typeof platformTenantsQuery.queryFn>>
>[number]
export type PlatformTenantDetail = Awaited<
  ReturnType<NonNullable<ReturnType<typeof platformTenantQuery>['queryFn']>>
>

/** Leaves a support visit and starts fresh: nothing of the tenant stays cached. */
export async function leaveSupportVisit() {
  await ok(client.api.platform.exit.$post())
  window.location.assign('/admin')
}

export const phaseTone: Record<SubscriptionPhase, 'info' | 'ok' | 'warn' | 'err'> = {
  trial: 'info',
  active: 'ok',
  grace: 'warn',
  read_only: 'err',
  suspended: 'err',
}

export const planText = (plan: PlanKey | null, cycle: BillingCycle | null) =>
  plan ? `${plans[plan].name}${cycle ? ` · ${cycleLabel[cycle].toLowerCase()}` : ''}` : '—'
