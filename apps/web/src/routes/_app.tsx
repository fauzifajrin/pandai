import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { AppShell } from '@/components/app-shell'
import { showTenant } from '@/lib/api'
import { authClient } from '@/lib/auth'
import { meQuery } from '@/lib/me'

/** Signed-in area: requires a session and an active tenant (organization). */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location, context }) => {
    const { data: session } = await authClient.getSession()
    if (!session) throw redirect({ to: '/login', search: { redirect: location.href } })

    if (!session.session.activeOrganizationId) {
      const { data: orgs } = await authClient.organization.list()
      const first = orgs?.[0]
      if (!first) throw redirect({ to: '/onboarding' })
      await authClient.organization.setActive({ organizationId: first.id })
      showTenant(first.id)
    }
    // Menus depend on the role; load it before the first paint. Errors surface in the pages.
    await context.queryClient.prefetchQuery(meQuery)
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
})
