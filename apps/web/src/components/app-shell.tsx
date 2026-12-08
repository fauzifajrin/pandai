import { Link, useNavigate } from '@tanstack/react-router'
import { FileText, LayoutDashboard, LogOut, type LucideIcon, Settings, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth'
import { initials } from '@/lib/utils'

type NavItem = {
  to: '/' | '/penawaran' | '/pelanggan' | '/pengaturan'
  label: string
  icon: LucideIcon
  exact?: boolean
}

const main: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, exact: true },
  { to: '/penawaran', label: 'Penawaran', icon: FileText },
]
const masterData: NavItem[] = [{ to: '/pelanggan', label: 'Pelanggan', icon: Users }]
const system: NavItem[] = [{ to: '/pengaturan', label: 'Pengaturan', icon: Settings }]

const navLink =
  'flex min-h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-ink-2 no-underline hover:bg-hover hover:text-foreground [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-faint data-[status=active]:bg-accent data-[status=active]:font-semibold data-[status=active]:text-accent-foreground [&[data-status=active]_svg]:text-primary'

function NavLinks({ items }: { items: NavItem[] }) {
  return items.map(({ to, label, icon: Icon, exact }) => (
    <Link key={to} to={to} activeOptions={{ exact }} className={navLink}>
      <Icon strokeWidth={2} aria-hidden="true" />
      <span>{label}</span>
    </Link>
  ))
}

function TenantBadge() {
  const { data: org } = authClient.useActiveOrganization()
  const name = org?.name ?? 'Memuat…'
  const members = org?.members?.length ?? 0
  return (
    <div className="flex min-h-11 items-center gap-2.5 rounded-lg border border-chrome bg-subtle px-2 py-1.5">
      <span className="flex size-[26px] flex-none items-center justify-center rounded-md bg-foreground text-[11px] font-bold text-white">
        {org ? initials(org.name) : ''}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[13px] font-semibold">{name}</span>
        <span className="text-xs text-faint">{members} pengguna</span>
      </span>
    </div>
  )
}

function UserMenu() {
  const navigate = useNavigate()
  const { data } = authClient.useSession()
  const user = data?.user

  async function signOut() {
    await authClient.signOut()
    await navigate({ to: '/login' })
  }

  return (
    <div className="flex items-center gap-2.5">
      <span className="flex size-8 items-center justify-center rounded-full bg-accent-tint text-xs font-semibold text-accent-foreground">
        {user ? initials(user.name) : ''}
      </span>
      <span className="hidden flex-col sm:flex">
        <span className="text-[13px] font-semibold">{user?.name}</span>
        <span className="text-xs text-faint">{user?.email}</span>
      </span>
      <Button variant="ghost" size="icon" aria-label="Keluar" title="Keluar" onClick={signOut}>
        <LogOut />
      </Button>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="sticky top-0 hidden h-dvh w-[232px] flex-none flex-col gap-4 border-r border-chrome bg-card px-3 py-4 md:flex">
        <div className="px-2 py-1">
          <Logo />
        </div>
        <TenantBadge />
        <nav aria-label="Menu utama" className="flex flex-col gap-px">
          <NavLinks items={main} />
          <div className="px-2.5 pt-4 pb-1 text-xs font-medium text-faint">Master data</div>
          <NavLinks items={masterData} />
        </nav>
        <nav aria-label="Sistem" className="mt-auto flex flex-col gap-px">
          <NavLinks items={system} />
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex min-h-14 items-center gap-3 border-b border-chrome bg-card px-4 md:px-8">
          <div className="md:hidden">
            <Logo />
          </div>
          <span className="flex-1" />
          <UserMenu />
        </header>
        <nav
          aria-label="Menu utama"
          className="flex gap-1 overflow-x-auto border-b border-chrome bg-card px-3 py-2 md:hidden"
        >
          <NavLinks items={[...main, ...masterData, ...system]} />
        </nav>
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </div>
  )
}
