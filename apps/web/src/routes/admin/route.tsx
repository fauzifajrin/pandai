import { createFileRoute, Link, Outlet, redirect } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { Logo } from '@/components/logo'
import { ApiError } from '@/lib/api'
import { authClient } from '@/lib/auth'
import { platformMeQuery } from '@/lib/platform'

/** The platform's back office, outside any tenant. */
export const Route = createFileRoute('/admin')({
  beforeLoad: async ({ location, context }) => {
    const { data: session } = await authClient.getSession()
    if (!session) throw redirect({ to: '/login', search: { redirect: location.href } })
    const me = await context.queryClient.ensureQueryData(platformMeQuery)
    if (!me.admin) throw new ApiError(403, 'Khusus admin platform', 'platform_admin_only')
  },
  component: AdminLayout,
})

function AdminLayout() {
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 flex min-h-14 items-center gap-3 border-b border-chrome bg-card px-4 md:px-8">
        <Logo />
        <span className="rounded bg-foreground px-1.5 py-0.5 text-[11px] font-semibold text-white">
          Admin platform
        </span>
        <nav className="ml-2 flex items-center gap-1 text-[13px] font-medium">
          {(
            [
              { to: '/admin', label: 'Tenant', exact: true },
              { to: '/admin/asisten', label: 'Asisten AI', exact: false },
            ] as const
          ).map((l) => (
            <Link
              key={l.to}
              to={l.to}
              activeOptions={{ exact: l.exact }}
              className="rounded-md px-2.5 py-1.5 text-muted-foreground no-underline hover:bg-hover hover:text-foreground"
              activeProps={{ className: 'bg-hover text-foreground' }}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <span className="flex-1" />
        <Link
          to="/dashboard"
          className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Ke aplikasi
        </Link>
      </header>
      <main className="mx-auto w-full max-w-[1200px] px-4 py-6 md:px-8 md:py-8">
        <Outlet />
      </main>
    </div>
  )
}
