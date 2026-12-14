import type { Permission } from '@fabrikasi/core/permissions'
import type { AddonKey, PlanFeature } from '@fabrikasi/core/plans'
import { type QueryClient, queryOptions, useQuery } from '@tanstack/react-query'
import { ApiError, client, ok, showTenant } from './api'

/** The signed-in member's roles and permissions in the active tenant. */
export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async () => {
    // Asked without naming a tenant: this is how the tab learns which one is active.
    const me = await (await ok(client.api.me.$get({}, { headers: { 'x-tenant': '' } }))).json()
    showTenant(me.tenant.id)
    return me
  },
  staleTime: 60_000,
})

/**
 * Whether the member may do something, for showing menus and buttons. The API
 * enforces the same rules; while loading, nothing extra is shown.
 */
export function useCan() {
  const { data } = useQuery(meQuery)
  return (permission: Permission) => data?.permissions.includes(permission) ?? false
}

/**
 * For a route's `beforeLoad`: refuses pages the member's role can't use (it needs
 * one of `permissions`), shown by the route error.
 */
export async function requireCan(queryClient: QueryClient, ...permissions: Permission[]) {
  const me = await queryClient.ensureQueryData(meQuery)
  if (!permissions.some((p) => me.permissions.includes(p))) {
    throw new ApiError(403, 'Peranmu tidak punya akses untuk ini', 'forbidden')
  }
}

/** The tenant's subscription as every member sees it: phase, plan, what the plan includes. */
export function useSubscription() {
  return useQuery(meQuery).data?.subscription
}

/** Whether the tenant's plan includes a module. True while loading, so nothing flickers away. */
export function useFeature(feature: PlanFeature) {
  const subscription = useSubscription()
  return subscription ? subscription.features.includes(feature) : true
}

/** Whether a paid add-on is on: every one during the trial, the paid ones after. */
export function useAddon(addon: AddonKey) {
  const subscription = useSubscription()
  return subscription ? subscription.addons.includes(addon) : true
}

/** The active tenant's name and head count; refetch `meQuery` after renaming or changing the team. */
export function useTenant() {
  return useQuery(meQuery).data?.tenant
}

/** Whether the server can send email; without it quotes go out by WhatsApp only. */
export function useEmailEnabled() {
  return useQuery(meQuery).data?.emailEnabled ?? false
}

/** A platform admin's support visit in this tenant, when that is who is signed in. */
export function useSupportVisit() {
  return useQuery(meQuery).data?.support ?? null
}
