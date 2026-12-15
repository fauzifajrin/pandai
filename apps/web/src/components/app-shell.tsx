import { addDays, todayIn } from '@fabrikasi/core/numbering'
import type { Permission } from '@fabrikasi/core/permissions'
import { daysBetween } from '@fabrikasi/core/plans'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Bell,
  Boxes,
  Calculator,
  ChartColumn,
  ChevronsUpDown,
  FileText,
  FolderKanban,
  Globe,
  HardHat,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  type LucideIcon,
  Plus,
  ReceiptText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { AssistantLauncher } from '@/components/assistant/assistant-launcher'
import { fileUrl } from '@/components/file-upload'
import { Logo } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { announceTenant, client, ok } from '@/lib/api'
import { clearQuoteDrafts } from '@/lib/assistant'
import { authClient } from '@/lib/auth'
import { useCan, useSubscription, useSupportVisit, useTenant } from '@/lib/me'
import { notificationsQuery } from '@/lib/notifications'
import { leaveSupportVisit, platformMeQuery } from '@/lib/platform'
import { formatDate, formatRelative, formatTimestamp } from '@/lib/quotes'
import { settingsQuery } from '@/lib/settings'
import { cn, initials } from '@/lib/utils'

type NavItem = {
  to:
    | '/dashboard'
    | '/leads'
    | '/estimasi'
    | '/penawaran'
    | '/proyek'
    | '/surat-jalan'
    | '/invoice'
    | '/kas'
    | '/laporan'
    | '/pelanggan'
    | '/vendor'
    | '/pembelian'
    | '/stok'
    | '/aset'
    | '/lapangan'
    | '/website'
    | '/pengaturan'
    | '/bantuan'
  label: string
  icon: LucideIcon
  exact?: boolean
  /** Another path that also lights this item up. */
  alsoActive?: string
  /** Hidden from members whose role has none of these. */
  permission?: Permission | Permission[]
}

const main: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
  { to: '/leads', label: 'Leads', icon: Inbox, permission: 'leads.view' },
  { to: '/estimasi', label: 'Estimasi HPP', icon: Calculator, permission: 'costing.view' },
  { to: '/penawaran', label: 'Penawaran', icon: FileText, permission: 'quotes.view' },
  { to: '/proyek', label: 'Proyek', icon: FolderKanban, permission: 'projects.view' },
  { to: '/lapangan', label: 'Lapangan', icon: HardHat, permission: 'projects.progress' },
  {
    to: '/surat-jalan',
    label: 'Surat jalan & BAST',
    icon: Truck,
    permission: 'projects.view',
    alsoActive: '/bast',
  },
  { to: '/invoice', label: 'Invoice', icon: ReceiptText, permission: 'invoices.view' },
  { to: '/pembelian', label: 'Pembelian', icon: ShoppingCart, permission: 'purchases.view' },
  { to: '/stok', label: 'Stok material', icon: Boxes, permission: 'stock.view' },
  { to: '/aset', label: 'Aset & alat', icon: Wrench, permission: 'assets.view' },
  { to: '/kas', label: 'Kas & biaya', icon: Wallet, permission: ['cash.view', 'cash.record'] },
  { to: '/laporan', label: 'Laporan', icon: ChartColumn, permission: 'reports.view' },
]
const masterData: NavItem[] = [
  { to: '/pelanggan', label: 'Pelanggan', icon: Users, permission: 'customers.view' },
  { to: '/vendor', label: 'Vendor', icon: Store, permission: 'vendors.view' },
]
const system: NavItem[] = [
  { to: '/website', label: 'Website', icon: Globe, permission: 'settings.edit' },
  { to: '/pengaturan', label: 'Pengaturan', icon: Settings },
  { to: '/bantuan', label: 'Bantuan', icon: LifeBuoy },
]

const navLink =
  'flex min-h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-ink-2 no-underline hover:bg-hover hover:text-foreground [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-faint data-[status=active]:bg-accent data-[status=active]:font-semibold data-[status=active]:text-accent-foreground [&[data-status=active]_svg]:text-primary'

const navActive =
  'bg-accent font-semibold text-accent-foreground hover:bg-accent hover:text-accent-foreground [&_svg]:text-primary'

function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  return items.map(({ to, label, icon: Icon, exact, alsoActive }) => {
    const also =
      alsoActive !== undefined && (pathname === alsoActive || pathname.startsWith(`${alsoActive}/`))
    return (
      <Link
        key={to}
        to={to}
        activeOptions={{ exact }}
        className={cn(navLink, also && navActive)}
        aria-current={also ? 'page' : undefined}
      >
        <Icon strokeWidth={2} aria-hidden="true" />
        <span>{label}</span>
      </Link>
    )
  })
}

/** Closes a popover on Escape or a click outside `ref`. */
function useDismiss(open: boolean, close: () => void, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const onEvent = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)
      )
        close()
    }
    document.addEventListener('mousedown', onEvent)
    document.addEventListener('keydown', onEvent)
    return () => {
      document.removeEventListener('mousedown', onEvent)
      document.removeEventListener('keydown', onEvent)
    }
  }, [open, close, ref])
}

function TenantBadge() {
  const org = useTenant()
  const { data: orgs } = authClient.useListOrganizations()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const others = (orgs ?? []).filter((o) => o.id !== org?.id)

  useDismiss(open, () => setOpen(false), menu)

  async function switchTo(organizationId: string) {
    setOpen(false)
    const { error } = await authClient.organization.setActive({ organizationId })
    if (error) return
    // Nothing cached from the previous tenant may show in the next one, in any tab.
    announceTenant(organizationId)
    queryClient.clear()
    await navigate({ to: '/dashboard' })
  }

  const name = org?.name ?? 'Memuat…'
  const members = org?.members ?? 0
  const { data: settings } = useQuery({ ...settingsQuery, enabled: Boolean(org) })
  const logo = settings?.company.logoFileId
  return (
    <div ref={menu} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-chrome bg-subtle px-2 py-1.5 text-left hover:bg-hover"
      >
        {logo ? (
          <img
            src={fileUrl(logo)}
            alt=""
            className="size-[26px] flex-none rounded-md bg-card object-contain"
          />
        ) : (
          <span className="flex size-[26px] flex-none items-center justify-center rounded-md bg-foreground text-[11px] font-bold text-white">
            {org ? initials(org.name) : ''}
          </span>
        )}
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

function NotificationBell() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data } = useQuery(notificationsQuery)
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const unread = data?.unreadCount ?? 0

  const markSeen = useMutation({
    mutationFn: async () => (await ok(client.api.notifications.seen.$post())).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationsQuery.queryKey }),
  })

  // A customer answer changes quote statuses (and wins their leads): refresh them when something new arrives.
  const newest = data?.items[0]?.id
  const lastNewest = useRef(newest)
  useEffect(() => {
    if (lastNewest.current !== undefined && newest !== lastNewest.current) {
      void queryClient.invalidateQueries({ queryKey: ['quotes'] })
      void queryClient.invalidateQueries({ queryKey: ['leads'] })
    }
    lastNewest.current = newest
  }, [newest, queryClient])

  // Unread items stay highlighted while the panel is open; closing it marks them seen.
  const close = () => {
    setOpen(false)
    if (unread > 0 && !markSeen.isPending) markSeen.mutate()
  }
  useDismiss(open, close, panel)

  return (
    <div ref={panel} className="relative">
      <Button
        variant="ghost"
        size="icon"
        aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi'}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="relative"
      >
        <Bell />
        {unread > 0 ? (
          <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </Button>
      {open ? (
        <div className="fixed inset-x-4 top-14 z-30 overflow-hidden rounded-xl border border-chrome bg-card shadow-card sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[360px]">
          <div className="border-b border-divider px-4 py-3 text-sm font-semibold">Notifikasi</div>
          {data && data.items.length > 0 ? (
            <ul className="max-h-[min(420px,70dvh)] divide-y divide-divider overflow-y-auto">
              {data.items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    disabled={
                      !n.quoteId &&
                      !n.invoiceId &&
                      !n.projectId &&
                      !n.leadId &&
                      !n.kind.startsWith('billing_') &&
                      n.kind !== 'tax_invoice_due' &&
                      n.kind !== 'asset_service_due'
                    }
                    onClick={async () => {
                      close()
                      if (n.kind.startsWith('billing_'))
                        await navigate({ to: '/pengaturan/langganan' })
                      else if (n.kind === 'tax_invoice_due')
                        await navigate({ to: '/invoice/faktur-pajak' })
                      else if (n.kind === 'asset_service_due')
                        await navigate(
                          n.assetId
                            ? { to: '/aset/$id', params: { id: n.assetId } }
                            : { to: '/aset', search: { servis: true } },
                        )
                      else if (n.invoiceId)
                        await navigate({ to: '/invoice/$id', params: { id: n.invoiceId } })
                      else if (n.quoteId)
                        await navigate({ to: '/penawaran/$id', params: { id: n.quoteId } })
                      else if (n.projectId)
                        await navigate({ to: '/proyek/$id', params: { id: n.projectId } })
                      else if (n.leadId)
                        await navigate({ to: '/leads/$id', params: { id: n.leadId } })
                    }}
                    className={cn(
                      'flex w-full cursor-pointer gap-3 px-4 py-3 text-left hover:bg-hover disabled:cursor-default',
                      n.unread && 'bg-accent/40',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-1.5 size-2 flex-none rounded-full',
                        n.unread ? 'bg-primary' : 'bg-transparent',
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold">{n.title}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[13px] text-muted-foreground">
                        {n.body}
                      </span>
                      <span className="mt-1 block text-xs text-faint">
                        {formatRelative(n.createdAt)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">
              Belum ada notifikasi. Kabar muncul di sini saat pelanggan membuka atau menanggapi
              penawaran.
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}

function UserMenu() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data } = authClient.useSession()
  const { data: platform } = useQuery(platformMeQuery)
  const user = data?.user

  async function signOut() {
    await authClient.signOut()
    queryClient.clear()
    clearQuoteDrafts()
    await navigate({ to: '/login' })
  }

  return (
    <div className="flex items-center gap-2.5">
      {platform?.admin ? (
        <Link
          to="/admin"
          title="Admin platform"
          className="hidden items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium text-muted-foreground hover:bg-hover hover:text-foreground sm:flex"
        >
          <ShieldCheck className="size-4" aria-hidden="true" />
          Admin
        </Link>
      ) : null}
      <Link
        to="/akun"
        title="Akun saya"
        className="flex items-center gap-2.5 rounded-md py-0.5 pr-1.5 pl-0.5 hover:bg-hover"
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-accent-tint text-xs font-semibold text-accent-foreground">
          {user ? initials(user.name) : ''}
        </span>
        <span className="hidden flex-col sm:flex">
          <span className="text-[13px] font-semibold">{user?.name}</span>
          <span className="text-xs text-faint">{user?.email}</span>
        </span>
      </Link>
      <Button variant="ghost" size="icon" aria-label="Keluar" title="Keluar" onClick={signOut}>
        <LogOut />
      </Button>
    </div>
  )
}

/** The menu without the items the member's role can't open. */
function useNav() {
  const can = useCan()
  const allowed = (p: NavItem['permission']) =>
    !p || (Array.isArray(p) ? p.some((one) => can(one)) : can(p))
  const visible = (items: NavItem[]) => items.filter((i) => allowed(i.permission))
  return { main: visible(main), masterData: visible(masterData), system: visible(system) }
}

export function AppShell({ children }: { children: ReactNode }) {
  const { main, masterData, system } = useNav()
  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="sticky top-0 hidden h-dvh w-[232px] flex-none flex-col gap-4 border-r border-chrome bg-card px-3 py-4 md:flex">
        <div className="px-2 py-1">
          <Logo />
        </div>
        <TenantBadge />
        <nav aria-label="Menu utama" className="flex flex-col gap-px">
          <NavLinks items={main} />
          {masterData.length > 0 && (
            <>
              <div className="px-2.5 pt-4 pb-1 text-xs font-medium text-faint">Master data</div>
              <NavLinks items={masterData} />
            </>
          )}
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
          <NotificationBell />
          <UserMenu />
        </header>
        <nav
          aria-label="Menu utama"
          className="flex gap-1 overflow-x-auto border-b border-chrome bg-card px-3 py-2 md:hidden"
        >
          <NavLinks items={[...main, ...masterData, ...system]} />
        </nav>
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 pt-6 pb-24 md:px-8 md:pt-8">
          <SubscriptionGate>{children}</SubscriptionGate>
        </main>
      </div>
      <AssistantLauncher />
    </div>
  )
}

const bannerTone = {
  info: 'bg-info-bg text-info',
  warn: 'bg-warn-bg text-warn',
  err: 'bg-err-bg text-err',
}

/**
 * The subscription's state on every page: the trial's last week (owner only),
 * unpaid, read-only. A suspended tenant sees only why.
 */
function SubscriptionGate({ children }: { children: ReactNode }) {
  const subscription = useSubscription()
  const visit = useSupportVisit()
  const can = useCan()
  if (subscription?.phase === 'suspended') {
    return (
      <div className="mx-auto mt-10 grid max-w-md gap-2 rounded-xl border border-chrome bg-card p-6 text-center">
        <h1 className="text-lg font-semibold">Akun ditangguhkan</h1>
        <p className="text-sm text-muted-foreground">
          Akses ke data usaha ini sedang dihentikan. Hubungi support Pandai untuk membukanya lagi.
        </p>
      </div>
    )
  }

  let banner: { tone: keyof typeof bannerTone; text: string; action: string } | null = null
  const owner = can('billing.manage')
  if (subscription?.phase === 'trial' && owner) {
    const left = daysBetween(todayIn(), subscription.accessEnd)
    if (left <= 7) {
      banner = {
        tone: 'info',
        text:
          left > 0
            ? `Masa coba berakhir ${formatDate(subscription.accessEnd)}, ${left} hari lagi.`
            : 'Masa coba berakhir hari ini.',
        action: 'Pilih paket',
      }
    }
  } else if (subscription?.phase === 'grace') {
    banner = {
      tone: 'warn',
      text: `Langganan belum dibayar. Mulai ${formatDate(addDays(subscription.graceEnd, 1))} akun jadi baca saja.`,
      action: 'Bayar tagihan',
    }
  } else if (subscription?.phase === 'read_only') {
    banner = {
      tone: 'err',
      text: `Akun baca saja karena langganan berakhir. Data dihapus pada ${formatDate(subscription.deleteOn)} kalau belum dibayar.`,
      action: 'Bayar tagihan',
    }
  }

  return (
    <>
      {visit ? (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-foreground px-4 py-3 text-sm text-white"
        >
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4 flex-none" aria-hidden="true" />
            Mode support di {visit.tenantName} sampai {formatTimestamp(visit.endsAt)}. Semua
            perubahan tercatat atas namamu.
          </span>
          <button
            type="button"
            onClick={() => void leaveSupportVisit()}
            className="cursor-pointer font-semibold underline underline-offset-2"
          >
            Keluar dari tenant
          </button>
        </div>
      ) : null}
      {banner ? (
        <div
          role="status"
          className={cn(
            'mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-4 py-3 text-sm',
            bannerTone[banner.tone],
          )}
        >
          <span>{banner.text}</span>
          {owner ? (
            <Link to="/pengaturan/langganan" className="font-semibold underline underline-offset-2">
              {banner.action}
            </Link>
          ) : (
            <span>Hubungi owner untuk memperpanjang.</span>
          )}
        </div>
      ) : null}
      {children}
    </>
  )
}
