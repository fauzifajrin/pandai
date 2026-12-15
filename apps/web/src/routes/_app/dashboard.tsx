import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { type SetupStep, setupStepText } from '@fabrikasi/core/setup'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, type LinkProps } from '@tanstack/react-router'
import {
  AlertTriangle,
  CalendarClock,
  Check,
  FileSpreadsheet,
  FolderKanban,
  HardHat,
  ReceiptText,
  Wallet,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Attention } from '@/components/dashboard/attention'
import { Performance } from '@/components/dashboard/performance'
import { PageHeader } from '@/components/page-header'
import { PlanNotice } from '@/components/plan-notice'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import {
  type Dashboard,
  type DashboardPeriod,
  dashboardQuery,
  dashboardTrendQuery,
  type ProfitRow,
} from '@/lib/dashboard'
import { downloadXlsx } from '@/lib/excel'
import { useCan, useFeature, useTenant } from '@/lib/me'
import { onboardingQuery } from '@/lib/onboarding'
import { projectStatusMeta } from '@/lib/projects'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const defaultPeriod: DashboardPeriod = '12'

export const Route = createFileRoute('/_app/dashboard')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.prefetchQuery(dashboardQuery),
      context.queryClient.prefetchQuery(dashboardTrendQuery(defaultPeriod)),
    ]),
  component: DashboardPage,
})

function DashboardPage() {
  const org = useTenant()
  const { data } = useQuery(dashboardQuery)
  const can = useCan()
  const projectProfit = useFeature('projectProfit')
  const [period, setPeriod] = useState<DashboardPeriod>(defaultPeriod)
  const showTrends = can('cash.view') || can('quotes.view')

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={[org?.name, data ? formatDate(data.today) : null].filter(Boolean).join(' · ')}
      />
      {can('settings.edit') ? <SetupChecklist /> : null}
      {data ? (
        <>
          <Tiles data={data} />
          {showTrends ? <Performance period={period} onPeriod={setPeriod} /> : null}
          <Attention data={data} />
          {data.profit ? (
            <ProjectProfits rows={data.profit} showPlan={can('costing.view')} />
          ) : !projectProfit && can('projects.value') && can('cash.view') ? (
            <Card className="p-6">
              <h2 className="text-[15px] font-semibold">Laba per proyek</h2>
              <p className="mt-1 mb-3 max-w-prose text-sm text-muted-foreground">
                Nilai kontrak dikurangi biaya yang dicatat ke tiap proyek, langsung terlihat proyek
                mana yang untung.
              </p>
              <PlanNotice feature="projectProfit" className="mb-0" />
            </Card>
          ) : (
            <Card className="p-6">
              <h2 className="text-[15px] font-semibold">Pekerjaan di lapangan</h2>
              <p className="mt-1 max-w-prose text-sm text-muted-foreground">
                Lapor progress, kendala, dan foto pekerjaan dari HP. Kantor langsung melihatnya di
                halaman proyek.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {can('projects.progress') ? (
                  <Link to="/lapangan" className={buttonVariants({ variant: 'primary' })}>
                    <HardHat aria-hidden="true" />
                    Lapor progress
                  </Link>
                ) : null}
                <Link to="/proyek" className={buttonVariants()}>
                  <FolderKanban aria-hidden="true" />
                  Buka proyek
                </Link>
              </div>
            </Card>
          )}
        </>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="h-[132px] animate-pulse bg-subtle/60" />
          ))}
        </div>
      )}
    </>
  )
}

const setupCollapsedKey = 'pandai:setup-collapsed'

/** The setup steps a new tenant still has to do; gone once all six are done. */
function SetupChecklist() {
  const { data } = useQuery(onboardingQuery)
  // The guide can fold to one line, so balances and receivables come first.
  const [collapsed, setCollapsed] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem(setupCollapsedKey) === '1',
  )
  if (!data || data.complete) return null
  const fold = (value: boolean) => {
    setCollapsed(value)
    if (value) localStorage.setItem(setupCollapsedKey, '1')
    else localStorage.removeItem(setupCollapsedKey)
  }
  // With a quote made, what is left of that step is the WhatsApp test.
  const title = (key: SetupStep, done: boolean) =>
    setupStepText(key, done, Boolean(data.firstQuote)).title
  const next = data.steps.find((s) => !s.done)
  const summary = (
    <p className="text-[13px] text-muted-foreground">
      {data.doneCount} dari {data.steps.length} langkah selesai
      {next ? ` · berikutnya: ${title(next.key, false).toLowerCase()}` : ''}
    </p>
  )
  if (collapsed) {
    return (
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-2.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 className="text-[13px] font-semibold">Siapkan usahamu</h2>
          {summary}
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => fold(false)}>
            Tampilkan
          </Button>
          <Link to="/mulai" className={buttonVariants({ size: 'sm' })}>
            Lanjutkan setup
          </Link>
        </div>
      </Card>
    )
  }
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <div>
          <h2 className="text-[15px] font-semibold">Siapkan usahamu</h2>
          {summary}
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => fold(true)}>
            Ciutkan
          </Button>
          <Link to="/mulai" className={buttonVariants({ variant: 'primary', size: 'sm' })}>
            Lanjutkan setup
          </Link>
        </div>
      </div>
      <ol className="grid gap-x-4 gap-y-2 px-5 py-4 text-sm sm:grid-cols-3">
        {data.steps.map((s, i) => (
          <li key={s.key} className="flex items-center gap-2">
            <span
              className={cn(
                'flex size-5 flex-none items-center justify-center rounded-full text-[11px] font-semibold',
                s.done
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-input text-muted-foreground',
              )}
            >
              {s.done ? <Check className="size-3" aria-label="Selesai" /> : i + 1}
            </span>
            <span className={s.done ? 'text-muted-foreground line-through' : ''}>
              {title(s.key, s.done)}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function Tiles({ data }: { data: Dashboard }) {
  const { cash, receivables, projects } = data
  const tiles: ReactNode[] = []
  if (cash) {
    tiles.push(
      <Tile
        key="cash"
        to="/kas"
        icon={<Wallet aria-hidden="true" />}
        label="Kas hari ini"
        value={formatRupiah(cash.balance)}
        detail={
          cash.transactionsToday
            ? `Masuk ${formatRupiah(cash.todayIn)} · keluar ${formatRupiah(cash.todayOut)}`
            : `Saldo ${cash.accounts.length} akun · belum ada transaksi hari ini`
        }
      />,
    )
  }
  if (receivables) {
    const overdue = receivables.overdue
    tiles.push(
      <Tile
        key="receivable"
        to="/invoice"
        search={{ view: 'open' }}
        icon={<ReceiptText aria-hidden="true" />}
        label="Total piutang"
        value={formatRupiah(receivables.receivable.amount)}
        detail={`${receivables.receivable.count} invoice belum lunas`}
        alert={
          overdue.count
            ? `${overdue.count} lewat jatuh tempo · ${formatRupiah(overdue.amount)}`
            : null
        }
      />,
      <Tile
        key="due"
        to="/invoice/aging"
        icon={<CalendarClock aria-hidden="true" />}
        label="Jatuh tempo minggu ini"
        value={formatRupiah(receivables.dueThisWeek.amount)}
        detail={
          receivables.dueThisWeek.count
            ? `${receivables.dueThisWeek.count} invoice dalam 7 hari`
            : 'Tidak ada tagihan jatuh tempo'
        }
      />,
    )
  }
  if (projects) {
    const s = projects.byStatus
    tiles.push(
      <Tile
        key="projects"
        to="/proyek"
        icon={<FolderKanban aria-hidden="true" />}
        label="Proyek aktif"
        value={String(projects.active)}
        detail={`Persiapan ${s.preparation} · fabrikasi ${s.fabrication} · kirim ${s.delivery}`}
        alert={projects.late ? `${projects.late} lewat target selesai` : null}
      />,
    )
  }
  if (tiles.length === 0) return null
  return (
    <div
      className={cn(
        'mb-6 grid gap-4 sm:grid-cols-2',
        tiles.length >= 4 ? 'lg:grid-cols-4' : tiles.length === 3 ? 'lg:grid-cols-3' : '',
      )}
    >
      {tiles}
    </div>
  )
}

function Tile({
  to,
  search,
  icon,
  label,
  value,
  detail,
  alert,
}: {
  to: LinkProps['to']
  search?: Record<string, string>
  icon: ReactNode
  label: string
  value: string
  detail: string
  alert?: string | null
}) {
  return (
    <Link
      to={to}
      search={search as never}
      className="group rounded-card border border-border bg-card p-5 shadow-card transition-colors hover:border-primary/40"
    >
      <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground [&_svg]:size-4 [&_svg]:text-faint">
        {icon}
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-[-0.02em]">{value}</div>
      <div className="mt-1 text-[13px] text-muted-foreground">{detail}</div>
      {alert ? (
        <div className="mt-2 flex items-center gap-1.5 text-[13px] font-medium text-warn">
          <AlertTriangle className="size-3.5" aria-hidden="true" />
          {alert}
        </div>
      ) : null}
    </Link>
  )
}

const running = new Set(['preparation', 'fabrication', 'delivery', 'completed', 'retention'])
const percent = (value: string | null) => (value === null ? '—' : `${value.replace('.', ',')}%`)

const th =
  'border-b border-divider px-4 py-2.5 text-right text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 first:text-left last:pr-5'
const td =
  'border-b border-divider px-4 py-3 text-right tabular-nums first:pl-5 first:text-left last:pr-5'

/** Contract value against planned HPP and booked costs, per project. */
function ProjectProfits({ rows, showPlan }: { rows: ProfitRow[]; showPlan: boolean }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.filter((r) => running.has(r.status))
  const total = (pick: (r: ProfitRow) => string | null) =>
    sumDecimals(shown.map((r) => pick(r) ?? '0'))
  const contract = total((r) => r.contractValue)
  const actual = total((r) => r.actual)
  const margin = sumDecimals([contract, `-${actual}`])

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div>
          <CardTitle>Laba per proyek</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            Nilai kontrak sebelum PPN, dikurangi biaya yang dicatat ke proyek di kas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <fieldset className="flex rounded-lg bg-subtle p-0.5">
            <legend className="sr-only">Tampilkan proyek</legend>
            {[
              { value: false, label: 'Aktif' },
              { value: true, label: 'Semua' },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                aria-pressed={all === o.value}
                onClick={() => setAll(o.value)}
                className={cn(
                  'rounded-md px-3 py-1 text-[13px] font-medium',
                  all === o.value
                    ? 'bg-card text-foreground shadow-card'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {o.label}
              </button>
            ))}
          </fieldset>
          <Button size="sm" variant="ghost" onClick={() => void exportProfits(shown, showPlan)}>
            <FileSpreadsheet aria-hidden="true" />
            Excel
          </Button>
        </div>
      </CardHeader>
      {shown.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          {all ? 'Belum ada proyek.' : 'Tidak ada proyek aktif.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Proyek
                </th>
                <th scope="col" className={th}>
                  Nilai kontrak
                </th>
                {showPlan ? (
                  <th scope="col" className={th}>
                    HPP rencana
                  </th>
                ) : null}
                <th scope="col" className={th}>
                  Biaya aktual
                </th>
                <th scope="col" className={th}>
                  Margin saat ini
                </th>
                {showPlan ? (
                  <th scope="col" className={th}>
                    Margin rencana
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const meta = projectStatusMeta[r.status]
                const used =
                  r.hpp && Number(r.hpp) > 0 ? (Number(r.actual) / Number(r.hpp)) * 100 : null
                return (
                  <tr key={r.id} className="relative hover:bg-subtle">
                    <td className={cn(td, 'max-w-[280px]')}>
                      <Link
                        to="/proyek/$id"
                        params={{ id: r.id }}
                        className="after:absolute after:inset-0 block truncate font-medium hover:text-accent-foreground"
                      >
                        {r.name}
                      </Link>
                      <div className="flex items-center gap-2 text-xs text-faint">
                        <span className="truncate">
                          {r.number} · {r.customerName}
                        </span>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                    </td>
                    <td className={td}>{formatRupiah(r.contractValue)}</td>
                    {showPlan ? (
                      <td className={cn(td, r.hpp ? '' : 'text-faint')}>
                        {r.hpp ? formatRupiah(r.hpp) : '—'}
                      </td>
                    ) : null}
                    <td className={td}>
                      {formatRupiah(r.actual)}
                      {used !== null ? (
                        <span
                          className="mt-1 ml-auto block h-1 w-20 overflow-hidden rounded-full bg-accent-tint"
                          role="img"
                          aria-label={`${Math.round(used)}% dari HPP rencana`}
                          title={`${Math.round(used)}% dari HPP rencana`}
                        >
                          <span
                            className={cn(
                              'block h-full rounded-full',
                              used > 100 ? 'bg-err' : used > 90 ? 'bg-warn' : 'bg-primary',
                            )}
                            style={{ width: `${Math.min(100, used)}%` }}
                          />
                        </span>
                      ) : null}
                    </td>
                    <td className={cn(td, Number(r.margin) < 0 ? 'text-err' : '')}>
                      {formatRupiah(r.margin)}
                      <div className="text-xs text-faint">{percent(r.marginPercent)}</div>
                    </td>
                    {showPlan ? (
                      <td className={cn(td, r.plannedMargin ? '' : 'text-faint')}>
                        {r.plannedMargin ? (
                          <>
                            {formatRupiah(r.plannedMargin)}
                            <div className="text-xs text-faint">
                              {percent(r.plannedMarginPercent)}
                            </div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    ) : null}
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="bg-subtle/60 font-semibold">
                <th scope="row" className={cn(td, 'border-0')}>
                  Total {shown.length} proyek
                </th>
                <td className={cn(td, 'border-0')}>{formatRupiah(contract)}</td>
                {showPlan ? (
                  <td className={cn(td, 'border-0')}>{formatRupiah(total((r) => r.hpp))}</td>
                ) : null}
                <td className={cn(td, 'border-0')}>{formatRupiah(actual)}</td>
                <td className={cn(td, 'border-0', Number(margin) < 0 ? 'text-err' : '')}>
                  {formatRupiah(margin)}
                </td>
                {showPlan ? <td className={cn(td, 'border-0')} /> : null}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  )
}

function exportProfits(rows: ProfitRow[], showPlan: boolean) {
  const n = (v: string | null) => (v === null ? null : Number(v))
  return downloadXlsx(
    'Laba per proyek.xlsx',
    [
      { header: 'Nomor', width: 14 },
      { header: 'Proyek', width: 34 },
      { header: 'Customer', width: 28 },
      { header: 'Status', width: 14 },
      { header: 'Nilai kontrak', width: 16 },
      ...(showPlan ? [{ header: 'HPP rencana', width: 16 }] : []),
      { header: 'Biaya aktual', width: 16 },
      { header: 'Margin', width: 16 },
      { header: 'Margin %', width: 10, format: '0.0' },
      ...(showPlan
        ? [
            { header: 'Margin rencana', width: 16 },
            { header: 'Margin rencana %', width: 10, format: '0.0' },
          ]
        : []),
    ],
    rows.map((r) => [
      r.number,
      r.name,
      r.customerName,
      projectStatusMeta[r.status].label,
      Number(r.contractValue),
      ...(showPlan ? [n(r.hpp)] : []),
      Number(r.actual),
      Number(r.margin),
      n(r.marginPercent),
      ...(showPlan ? [n(r.plannedMargin), n(r.plannedMarginPercent)] : []),
    ]),
  )
}
