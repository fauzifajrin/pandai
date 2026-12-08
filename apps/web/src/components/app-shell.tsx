import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ChevronsUpDown,
  FileText,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Plus,
  Settings,
  Users,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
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
  const { data: orgs } = authClient.useListOrganizations()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const others = (orgs ?? []).filter((o) => o.id !== org?.id)

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !menu.current?.contains(e.target as Node)
      )
        setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  async function switchTo(organizationId: string) {
    setOpen(false)
    const { error } = await authClient.organization.setActive({ organizationId })
    if (error) return
    // Nothing cached from the previous tenant may show in the next one.
    queryClient.clear()
    await navigate({ to: '/' })
  }

  const name = org?.name ?? 'Memuat…'
  const members = org?.members?.length ?? 0
  return (
    <div ref={menu} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-chrome bg-subtle px-2 py-1.5 text-left hover:bg-hover"
      >
        <span className="flex size-[26px] flex-none items-center justify-center rounded-md bg-foreground text-[11px] font-bold text-white">
          {org ? initials(org.name) : ''}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-semibold">{name}</span>
          <span className="text-xs text-faint">{members} pengguna</span>
        </span>
        <ChevronsUpDown className="size-4 flex-none text-faint" aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute inset-x-0 top-full z-20 mt-1 grid gap-px rounded-lg border border-chrome bg-card p-1 shadow-card"
        >
          {others.map((o) => (
            <button
              key={o.id}
              type="button"
              role="menuitem"
              onClick={() => switchTo(o.id)}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover"
            >
              <span className="flex size-5 flex-none items-center justify-center rounded bg-subtle text-[10px] font-bold">
                {initials(o.name)}
              </span>
              <span className="truncate">{o.name}</span>
            </button>
          ))}
          {others.length > 0 ? <div className="my-1 border-t border-divider" /> : null}
          <Link
            to="/onboarding"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-muted-foreground hover:bg-hover hover:text-foreground"
          >
            <Plus className="size-4" aria-hidden="true" />
            Tambah usaha
          </Link>
        </div>
      ) : null}
    </div>
  )
}

function UserMenu() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data } = authClient.useSession()
  const user = data?.user

  async function signOut() {
    await authClient.signOut()
    queryClient.clear()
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
