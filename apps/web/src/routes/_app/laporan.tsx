import { formatRupiah } from '@fabrikasi/core/money'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  BadgeCheck,
  Banknote,
  CalendarClock,
  CircleDollarSign,
  FileText,
  Gauge as GaugeIcon,
  Hammer,
  HandCoins,
  Layers,
  ListChecks,
  ReceiptText,
  Target,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { agingColor, chartColor, compactRupiah, formatPercent } from '@/components/charts'
import { PageHeader } from '@/components/page-header'
import {
  CardHead,
  ClosedCard,
  change,
  DeltaPill,
  type Gap,
  GapTable,
  Insight,
  KpiCard,
  MeasureList,
  rangeLabel,
  ScoreCard,
  Waterfall,
} from '@/components/reports/parts'
import { Card } from '@/components/ui/card'
import { requireCan } from '@/lib/me'
import {
  type MoneyReport,
  type ProjectReport,
  type Report,
  type ReportPeriod,
  reportQuery,
  type SalesReport,
} from '@/lib/reports'
import { cn } from '@/lib/utils'

const periods: { value: ReportPeriod; label: string; previous: string }[] = [
  { value: 'month', label: 'Bulan ini', previous: 'bulan lalu' },
  { value: 'quarter', label: 'Kuartal ini', previous: 'kuartal lalu' },
  { value: 'year', label: 'Tahun ini', previous: 'tahun lalu' },
]
type Tab = 'penjualan' | 'keuangan' | 'proyek'
const tabs: { value: Tab; label: string; icon: ReactNode }[] = [
  { value: 'penjualan', label: 'Penjualan', icon: <Trophy aria-hidden="true" /> },
  { value: 'keuangan', label: 'Keuangan', icon: <Wallet aria-hidden="true" /> },
  { value: 'proyek', label: 'Proyek', icon: <Hammer aria-hidden="true" /> },
]

type Search = { periode?: ReportPeriod; tab?: Tab }

export const Route = createFileRoute('/_app/laporan')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    periode: periods.some((p) => p.value === search.periode)
      ? (search.periode as ReportPeriod)
      : undefined,
    tab: tabs.some((t) => t.value === search.tab) ? (search.tab as Tab) : undefined,
  }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'reports.view'),
  component: ReportsPage,
})

const num = (value: string | number | null | undefined) => (value == null ? null : Number(value))

function ReportsPage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const period = search.periode ?? 'month'
  const { data, isPlaceholderData } = useQuery(reportQuery(period))
  const available = tabs.filter((t) =>
    t.value === 'penjualan' ? data?.sales : t.value === 'keuangan' ? data?.money : data?.projects,
  )
  const tab = available.find((t) => t.value === search.tab)?.value ?? available[0]?.value
  const p = periods.find((x) => x.value === period) ?? periods[0]
  const set = (next: Search) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true, resetScroll: false })

  return (
    <>
      <PageHeader
        title="Laporan"
        description={
          data
            ? `${rangeLabel(data.range.from, data.range.to)} dibanding ${rangeLabel(data.range.prevFrom, data.range.prevTo)} ${p?.previous ?? ''}`
            : 'Memuat…'
        }
        actions={
          <fieldset className="flex rounded-lg bg-chrome/70 p-0.5">
            <legend className="sr-only">Periode</legend>
            {periods.map((x) => (
              <button
                key={x.value}
                type="button"
                aria-pressed={period === x.value}
                onClick={() => set({ periode: x.value })}
                className={cn(
                  'rounded-md px-3 py-1 text-[13px] font-medium',
                  period === x.value
                    ? 'bg-card text-foreground shadow-card'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {x.label}
              </button>
            ))}
          </fieldset>
        }
      />
      {data ? (
        <div
          className={cn(
            'grid gap-6 transition-opacity [&>*]:min-w-0',
            isPlaceholderData && 'opacity-60',
          )}
        >
          <KpiStrip data={data} previous={p?.previous ?? ''} />
          {available.length > 0 ? (
            <div>
              <div
                role="tablist"
                aria-label="Bagian laporan"
                className="mb-4 flex gap-1 overflow-x-auto"
              >
                {available.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.value}
                    onClick={() => set({ tab: t.value })}
                    className={cn(
                      'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap [&_svg]:size-3.5',
                      tab === t.value
                        ? 'bg-card text-foreground shadow-card'
                        : 'text-muted-foreground hover:bg-hover hover:text-foreground',
                    )}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))}
              </div>
              <div role="tabpanel">
                {tab === 'penjualan' && data.sales ? (
                  <SalesTab sales={data.sales} previous={p?.previous ?? ''} />
                ) : null}
                {tab === 'keuangan' && data.money ? (
                  <MoneyTab money={data.money} data={data} previous={p?.previous ?? ''} />
                ) : null}
                {tab === 'proyek' && data.projects ? (
                  <ProjectsTab projects={data.projects} previous={p?.previous ?? ''} />
                ) : null}
              </div>
            </div>
          ) : (
            <Card className="p-6 text-sm text-muted-foreground">
              Peranmu belum punya akses ke data penjualan, keuangan, atau proyek.
            </Card>
          )}
        </div>
      ) : null}
    </>
  )
}

function KpiStrip({ data, previous }: { data: Report; previous: string }) {
  const cash = data.money?.cash
  const receivables = data.money?.receivables
  const contracts = data.projects?.contracts
  const sales = data.sales
  const note = (prev: string | number | null) => `${previous}: ${prev ?? '–'}`
  const cards: ReactNode[] = []
  if (cash) {
    cards.push(
      <KpiCard
        key="in"
        label="Uang masuk"
        icon={<Banknote aria-hidden="true" />}
        value={compactRupiah(Number(cash.current.in))}
        delta={change(num(cash.current.in), num(cash.previous.in), 'rupiah')}
        note={note(compactRupiah(Number(cash.previous.in)))}
        trend={cash.trend.map((t) => ({ month: t.month, value: t.in }))}
        format="rupiah"
      />,
    )
  }
  if (sales) {
    const won = sales.current.byOutcome.accepted
    cards.push(
      <KpiCard
        key="won"
        label="Penawaran menang"
        icon={<Trophy aria-hidden="true" />}
        value={compactRupiah(Number(won.amount))}
        unit={`${won.count} penawaran`}
        delta={change(num(won.amount), num(sales.previous.byOutcome.accepted.amount), 'rupiah')}
        note={note(compactRupiah(Number(sales.previous.byOutcome.accepted.amount)))}
        trend={sales.trend.map((t) => ({ month: t.month, value: t.won }))}
        format="rupiah"
      />,
    )
  }
  if (receivables) {
    cards.push(
      <KpiCard
        key="billed"
        label="Ditagihkan"
        icon={<ReceiptText aria-hidden="true" />}
        value={compactRupiah(Number(receivables.current.issued))}
        delta={change(num(receivables.current.issued), num(receivables.previous.issued), 'rupiah')}
        note={note(compactRupiah(Number(receivables.previous.issued)))}
        trend={receivables.trend.map((t) => ({ month: t.month, value: t.amount }))}
        format="rupiah"
      />,
    )
  }
  if (contracts) {
    cards.push(
      <KpiCard
        key="contracts"
        label="Kontrak baru"
        icon={<FileText aria-hidden="true" />}
        value={compactRupiah(Number(contracts.current.amount))}
        unit={`${contracts.current.count} proyek`}
        delta={change(num(contracts.current.amount), num(contracts.previous.amount), 'rupiah')}
        note={note(compactRupiah(Number(contracts.previous.amount)))}
        trend={contracts.trend.map((t) => ({ month: t.month, value: t.amount }))}
        format="rupiah"
      />,
    )
  } else if (sales) {
    cards.push(
      <KpiCard
        key="rate"
        label="Tingkat menang"
        icon={<Target aria-hidden="true" />}
        value={sales.current.winRate == null ? '–' : formatPercent(sales.current.winRate)}
        delta={change(sales.current.winRate, sales.previous.winRate, 'percent')}
        note={note(sales.previous.winRate == null ? null : formatPercent(sales.previous.winRate))}
        trend={sales.trend.map((t) => ({ month: t.month, value: t.winRate }))}
        format="percent"
      />,
    )
  }
  if (cards.length === 0) return null
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards}</div>
}

const topRow =
  'grid gap-5 [&>*]:min-w-0 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)_minmax(0,1.1fr)]'
const bottomRow = 'grid gap-5 [&>*]:min-w-0 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'

// ── Penjualan ──

function SalesTab({ sales, previous }: { sales: SalesReport; previous: string }) {
  const c = sales.current
  const o = c.byOutcome
  const lost = Number(o.rejected.amount) + Number(o.expired.amount)
  const gaps: Gap[] = [
    {
      key: 'waiting',
      title: 'Penawaran menunggu jawaban',
      note: 'Masih berlaku, belum dijawab pelanggan',
      count: sales.gaps.waiting.count,
      amount: sales.gaps.waiting.amount,
      likely: sales.gaps.waiting.likely,
      step: 'Follow up',
      link: { to: '/penawaran', search: { status: 'sent' } },
    },
    {
      key: 'expired',
      title: 'Kedaluwarsa tanpa jawaban',
      note: 'Lewat masa berlaku dalam 90 hari terakhir',
      count: sales.gaps.expired.count,
      amount: sales.gaps.expired.amount,
      likely: sales.gaps.expired.likely,
      step: 'Tawarkan ulang',
      link: { to: '/penawaran', search: { status: 'sent' } },
    },
    {
      key: 'drafts',
      title: 'Draft belum dikirim',
      note: 'Sudah dihitung, belum sampai ke pelanggan',
      count: sales.gaps.drafts.count,
      amount: sales.gaps.drafts.amount,
      likely: sales.gaps.drafts.likely,
      step: 'Kirim',
      link: { to: '/penawaran', search: { status: 'draft' } },
    },
    ...(sales.gaps.leads
      ? [
          {
            key: 'leads',
            title: 'Leads waktunya di-follow up',
            note: 'Tanggal follow up sudah lewat atau hari ini',
            count: sales.gaps.leads.count,
            amount: null,
            step: 'Hubungi',
            link: { to: '/leads' },
          } satisfies Gap,
        ]
      : []),
  ]
  const best = [...gaps]
    .filter((g) => g.count > 0 && g.likely)
    .sort((a, b) => Number(b.likely) - Number(a.likely))[0]
  return (
    <div className="grid gap-5 [&>*]:min-w-0">
      <div className={topRow}>
        <ScoreCard
          icon={<Target aria-hidden="true" />}
          title="Tingkat menang"
          note="Penawaran yang sudah ada hasilnya"
          value={c.winRate}
          foot={[
            {
              label: 'Menang',
              value: `+${compactRupiah(Number(o.accepted.amount))}`,
              tone: 'good',
            },
            { label: 'Kalah & kedaluwarsa', value: `−${compactRupiah(lost)}`, tone: 'bad' },
          ]}
        />
        <Card className="p-5">
          <CardHead
            icon={<GaugeIcon aria-hidden="true" />}
            title="Ukuran penjualan"
            note={`Dibanding ${previous}`}
          />
          <MeasureList
            previousLabel={previous}
            measures={[
              {
                label: 'Penawaran dibuat',
                current: c.sent,
                previous: sales.previous.sent,
                format: 'count',
              },
              {
                label: 'Nilai penawaran',
                current: num(c.amount),
                previous: num(sales.previous.amount),
                format: 'rupiah',
              },
              {
                label: 'Tingkat menang',
                current: c.winRate,
                previous: sales.previous.winRate,
                format: 'percent',
              },
              {
                label: 'Rata-rata nilai menang',
                current: num(c.averageWon),
                previous: num(sales.previous.averageWon),
                format: 'rupiah',
              },
              {
                label: 'Waktu sampai disetujui',
                note: 'Dari tanggal penawaran',
                current: c.daysToYes,
                previous: sales.previous.daysToYes,
                format: 'days',
                better: 'down',
              },
            ]}
          />
        </Card>
        <Card className="p-5">
          <CardHead
            icon={<Users aria-hidden="true" />}
            title="Pelanggan teratas"
            note="Nilai penawaran yang menang"
          />
          {sales.topCustomers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada penawaran yang menang di periode ini.
            </p>
          ) : (
            <ul className="grid gap-3">
              {sales.topCustomers.map((t) => (
                <li key={t.name} className="flex items-baseline justify-between gap-3 text-[13px]">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{t.name}</div>
                    <div className="text-xs text-faint">{t.count} penawaran</div>
                  </div>
                  <span
                    className="flex-none font-semibold tabular-nums"
                    title={formatRupiah(t.amount)}
                  >
                    {compactRupiah(Number(t.amount))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <div className={bottomRow}>
        <div className="grid min-w-0 content-start gap-4">
          <GapTable
            title="Peluang yang bisa ditutup"
            icon={<ListChecks aria-hidden="true" />}
            gaps={gaps}
            showLikely
          />
          {best ? (
            <Insight>
              <strong>{best.title}</strong> ada {best.count} senilai{' '}
              {compactRupiah(Number(best.amount))}.
              {c.winRate != null || sales.previous.winRate != null
                ? ` Dengan tingkat menangmu sekarang, follow up bisa membawa sekitar ${compactRupiah(Number(best.likely))} — langkah paling bernilai hari ini.`
                : ''}
            </Insight>
          ) : null}
        </div>
        <ClosedCard
          title="Diputuskan periode ini"
          icon={<BadgeCheck aria-hidden="true" />}
          headline={String(sales.closed.won + sales.closed.lost)}
          unit="penawaran dijawab"
          parts={[
            {
              key: 'won',
              label: 'Disetujui',
              value: sales.closed.won,
              color: chartColor.in,
              text: `${sales.closed.won} · ${compactRupiah(Number(sales.closed.wonAmount))}`,
            },
            {
              key: 'lost',
              label: 'Ditolak',
              value: sales.closed.lost,
              color: chartColor.rejected,
              text: String(sales.closed.lost),
            },
          ]}
          note="Dihitung dari tanggal pelanggan menjawab, kapan pun penawarannya dikirim."
        />
      </div>
    </div>
  )
}

// ── Keuangan ──

const agingLabels = {
  current: 'Belum jatuh tempo',
  d1_30: '1–30 hari',
  d31_60: '31–60 hari',
  d61_90: '61–90 hari',
  d90_plus: '> 90 hari',
} as const

function MoneyTab({
  money,
  data,
  previous,
}: {
  money: MoneyReport
  data: Report
  previous: string
}) {
  const r = money.receivables
  const cash = money.cash
  const gaps: Gap[] = []
  if (r) {
    gaps.push(
      {
        key: 'overdue',
        title: 'Invoice lewat jatuh tempo',
        note: 'Sudah lewat tanggal bayar, belum lunas',
        count: r.open.overdue.count,
        amount: r.open.overdue.amount,
        step: 'Tagih',
        link: { to: '/invoice/aging' },
      },
      {
        key: 'week',
        title: 'Jatuh tempo 7 hari ke depan',
        note: 'Ingatkan pelanggan sebelum telat',
        count: r.open.dueThisWeek.count,
        amount: r.open.dueThisWeek.amount,
        step: 'Ingatkan',
        link: { to: '/invoice' },
      },
      {
        key: 'drafts',
        title: 'Invoice draft belum dikirim',
        note: 'Tagihan yang belum sampai ke pelanggan',
        count: r.drafts.count,
        amount: r.drafts.amount,
        step: 'Kirim',
        link: { to: '/invoice' },
      },
    )
    if (r.unbilled) {
      gaps.push({
        key: 'unbilled',
        title: 'Termin proyek selesai belum ditagih',
        note: `${r.unbilled.projects} proyek sudah selesai, terminnya belum dibuat invoice`,
        count: r.unbilled.count,
        amount: r.unbilled.amount,
        step: 'Buat invoice',
        link: { to: '/proyek' },
      })
    }
  }
  if (money.payable) {
    gaps.push({
      key: 'payable',
      title: 'Hutang ke vendor',
      note: 'PO yang belum lunas dibayar',
      count: money.payable.count,
      amount: money.payable.amount,
      step: 'Lihat',
      link: { to: '/pembelian' },
    })
  }
  const best = [...gaps]
    .filter((g) => g.count > 0 && g.key !== 'payable')
    .sort((a, b) => Number(b.amount ?? 0) - Number(a.amount ?? 0))[0]
  const keptDelta = cash ? change(num(cash.current.kept), num(cash.previous.kept), 'rupiah') : null
  return (
    <div className="grid gap-5 [&>*]:min-w-0">
      <div className={topRow}>
        {r ? (
          <ScoreCard
            icon={<CalendarClock aria-hidden="true" />}
            title="Dibayar tepat waktu"
            note="Tagihan jatuh tempo di periode ini"
            value={r.current.onTimeRate}
            foot={[
              {
                label: 'Masuk tepat waktu',
                value: compactRupiah(Number(r.current.paidOnTime)),
                tone: 'good',
              },
              {
                label: 'Telat / belum',
                value: compactRupiah(Number(r.current.due) - Number(r.current.paidOnTime)),
                tone: Number(r.current.due) > Number(r.current.paidOnTime) ? 'bad' : undefined,
              },
            ]}
          />
        ) : null}
        <Card className={cn('p-5', !r && 'lg:col-span-2')}>
          <CardHead
            icon={<GaugeIcon aria-hidden="true" />}
            title="Ukuran keuangan"
            note={`Dibanding ${previous}`}
          />
          <MeasureList
            previousLabel={previous}
            measures={[
              ...(cash
                ? [
                    {
                      label: 'Uang masuk',
                      current: num(cash.current.in),
                      previous: num(cash.previous.in),
                      format: 'rupiah' as const,
                    },
                    {
                      label: 'Uang keluar',
                      current: num(cash.current.out),
                      previous: num(cash.previous.out),
                      format: 'rupiah' as const,
                      better: 'down' as const,
                    },
                  ]
                : []),
              ...(r
                ? [
                    {
                      label: 'Ditagihkan',
                      note: 'Invoice terbit, tanpa retensi',
                      current: num(r.current.issued),
                      previous: num(r.previous.issued),
                      format: 'rupiah' as const,
                    },
                    {
                      label: 'Lama pelanggan membayar',
                      note: 'Dari tanggal invoice sampai lunas',
                      current: r.current.paid.days,
                      previous: r.previous.paid.days,
                      format: 'days' as const,
                      better: 'down' as const,
                    },
                  ]
                : []),
            ]}
          />
        </Card>
        {r ? (
          <Card className="p-5">
            <CardHead
              icon={<HandCoins aria-hidden="true" />}
              title="Umur piutang"
              note={`Total ${compactRupiah(Number(r.aging.total))} belum dibayar`}
            />
            <ul className="grid gap-2.5 text-[13px]">
              {(Object.keys(agingLabels) as (keyof typeof agingLabels)[]).map((k) => {
                const bucket = r.aging.buckets[k]
                const share =
                  Number(r.aging.total) > 0
                    ? (Number(bucket.amount) / Number(r.aging.total)) * 100
                    : 0
                return (
                  <li key={k}>
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-2.5 rounded-[3px]"
                          style={{ background: agingColor[k] }}
                        />
                        {agingLabels[k]}
                      </span>
                      <span className="font-medium tabular-nums">
                        {compactRupiah(Number(bucket.amount))}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full" style={{ background: chartColor.track }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${share}%`,
                          minWidth: share > 0 ? 4 : 0,
                          background: agingColor[k],
                        }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>
        ) : null}
      </div>
      {cash ? (
        <Card className="p-5">
          <CardHead
            icon={<CircleDollarSign aria-hidden="true" />}
            title="Dari uang masuk sampai yang tersisa"
          />
          <div className="mb-5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-[30px] leading-tight font-semibold tracking-[-0.02em] tabular-nums">
              {formatRupiah(cash.current.kept)}
            </span>
            <span className="text-[13px] text-faint">
              {Number(cash.current.kept) >= 0 ? 'tersisa' : 'minus'}
            </span>
            <DeltaPill delta={keptDelta} />
            <span className="text-xs text-faint">
              {rangeLabel(data.range.from, data.range.to)} vs{' '}
              {rangeLabel(data.range.prevFrom, data.range.prevTo)} (
              {compactRupiah(Number(cash.previous.kept))})
            </span>
          </div>
          {Number(cash.current.in) === 0 && cash.waterfall.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada uang masuk atau keluar di periode ini.
            </p>
          ) : (
            <Waterfall
              cashIn={Number(cash.current.in)}
              steps={cash.waterfall.map((w) => ({ name: w.name, amount: Number(w.amount) }))}
              kept={Number(cash.current.kept)}
            />
          )}
        </Card>
      ) : null}
      {r || money.payable ? (
        <div className={bottomRow}>
          <div className="grid min-w-0 content-start gap-4">
            <GapTable
              title="Uang yang bisa ditarik"
              icon={<ListChecks aria-hidden="true" />}
              gaps={gaps}
            />
            {best ? (
              <Insight>
                <strong>{best.title}</strong>: {best.count} senilai{' '}
                {compactRupiah(Number(best.amount))}. Ini uang yang paling cepat bisa masuk ke kas
                kalau ditindaklanjuti sekarang.
              </Insight>
            ) : null}
          </div>
          {r ? (
            <ClosedCard
              title="Lunas periode ini"
              icon={<BadgeCheck aria-hidden="true" />}
              headline={String(r.current.paid.count)}
              unit={`invoice · ${compactRupiah(Number(r.current.paid.amount))}`}
              parts={[
                {
                  key: 'ontime',
                  label: 'Tepat waktu',
                  value: r.current.paid.onTime,
                  color: chartColor.in,
                  text: String(r.current.paid.onTime),
                },
                {
                  key: 'late',
                  label: 'Terlambat',
                  value: r.current.paid.count - r.current.paid.onTime,
                  color: chartColor.out,
                  text: String(r.current.paid.count - r.current.paid.onTime),
                },
              ]}
              note={
                r.current.paid.count > 0
                  ? `${formatPercent((r.current.paid.onTime / r.current.paid.count) * 100)} lunas sebelum jatuh tempo.`
                  : 'Belum ada invoice yang lunas di periode ini.'
              }
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// ── Proyek ──

const stageLabels = {
  preparation: 'Persiapan',
  fabrication: 'Fabrikasi',
  delivery: 'Kirim & pasang',
  retention: 'Masa retensi',
} as const

function ProjectsTab({ projects, previous }: { projects: ProjectReport; previous: string }) {
  const { counts } = projects
  const gaps: Gap[] = [
    {
      key: 'late',
      title: 'Proyek lewat target',
      note: 'Masih berjalan, tanggal targetnya sudah lewat',
      count: projects.gaps.late.count,
      amount: projects.gaps.late.value,
      step: 'Cek jadwal',
      link: { to: '/proyek' },
    },
    ...(projects.gaps.overrun
      ? [
          {
            key: 'overrun',
            title: 'Biaya melebihi rencana HPP',
            note: 'Nilai = kelebihan biaya dari estimasi',
            count: projects.gaps.overrun.count,
            amount: projects.gaps.overrun.amount,
            step: 'Lihat biaya',
            link: { to: '/proyek' },
          } satisfies Gap,
        ]
      : []),
    ...(projects.gaps.lowStock
      ? [
          {
            key: 'stock',
            title: 'Stok material di bawah minimum',
            note: 'Bisa menahan pekerjaan kalau habis',
            count: projects.gaps.lowStock.count,
            amount: null,
            step: 'Belanja',
            link: { to: '/stok' },
          } satisfies Gap,
        ]
      : []),
  ]
  const late = projects.gaps.late.count
  return (
    <div className="grid gap-5 [&>*]:min-w-0">
      <div className={topRow}>
        <ScoreCard
          icon={<CalendarClock aria-hidden="true" />}
          title="Sesuai jadwal"
          note="Proyek berjalan yang belum lewat target"
          value={projects.onTrackRate}
          foot={[
            { label: 'Sesuai jadwal', value: String(counts.active - counts.late), tone: 'good' },
            {
              label: 'Terlambat',
              value: String(counts.late),
              tone: counts.late > 0 ? 'bad' : undefined,
            },
          ]}
        />
        <Card className="p-5">
          {projects.margins ? (
            <>
              <CardHead
                icon={<GaugeIcon aria-hidden="true" />}
                title="Margin per proyek"
                note="Biaya sejauh ini dibanding nilai kontrak"
              />
              {projects.margins.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada proyek berjalan yang dicatat biayanya.
                </p>
              ) : (
                <MarginList rows={projects.margins} />
              )}
            </>
          ) : (
            <>
              <CardHead
                icon={<GaugeIcon aria-hidden="true" />}
                title="Ukuran proyek"
                note={`Dibanding ${previous}`}
              />
              <MeasureList
                previousLabel={previous}
                measures={[
                  {
                    label: 'Proyek selesai',
                    current: projects.completed.count,
                    previous: projects.completedBefore.count,
                    format: 'count',
                  },
                  {
                    label: 'Selesai tepat waktu',
                    current: projects.completed.onTime,
                    previous: projects.completedBefore.onTime,
                    format: 'count',
                  },
                ]}
              />
            </>
          )}
        </Card>
        <Card className="p-5">
          <CardHead
            icon={<Layers aria-hidden="true" />}
            title="Proyek per tahap"
            note={`${counts.active} sedang berjalan`}
          />
          <ul className="grid gap-3 text-[13px]">
            {(Object.keys(stageLabels) as (keyof typeof stageLabels)[]).map((k) => (
              <li key={k} className="flex items-center justify-between gap-3">
                <span>{stageLabels[k]}</span>
                <span className="font-semibold tabular-nums">{counts.byStatus[k]}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className={bottomRow}>
        <div className="grid min-w-0 content-start gap-4">
          <GapTable
            title="Yang perlu ditangani"
            icon={<ListChecks aria-hidden="true" />}
            gaps={gaps}
          />
          {late > 0 ? (
            <Insight>
              <strong>{late} proyek lewat target.</strong> Kabari pelanggannya dan perbarui target
              yang realistis, supaya termin berikutnya tidak ikut tertahan.
            </Insight>
          ) : null}
        </div>
        <ClosedCard
          title="Selesai periode ini"
          icon={<BadgeCheck aria-hidden="true" />}
          headline={String(projects.completed.count)}
          unit="proyek"
          parts={[
            {
              key: 'ontime',
              label: 'Tepat waktu',
              value: projects.completed.onTime,
              color: chartColor.in,
              text: String(projects.completed.onTime),
            },
            {
              key: 'late',
              label: 'Terlambat',
              value: projects.completed.count - projects.completed.onTime,
              color: chartColor.out,
              text: String(projects.completed.count - projects.completed.onTime),
            },
          ]}
          note={`${previous[0]?.toUpperCase()}${previous.slice(1)}: ${projects.completedBefore.count} proyek selesai.`}
        />
      </div>
    </div>
  )
}

/** Margin so far per job, with a tick at the margin its estimate planned. */
function MarginList({ rows }: { rows: NonNullable<ProjectReport['margins']> }) {
  const hasPlan = rows.some((r) => r.plannedMarginPercent != null)
  return (
    <>
      <ul className="grid gap-4">
        {rows.map((r) => {
          const margin = r.marginPercent ?? 0
          const plan = r.plannedMarginPercent
          const below = plan != null && margin < plan
          return (
            <li
              key={r.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5"
            >
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium">{r.name}</div>
                <div className="truncate text-[11px] text-faint">
                  {r.number} · {r.customerName}
                </div>
              </div>
              <div className="flex items-center gap-2 justify-self-end">
                <span
                  className={cn('text-[13px] font-semibold tabular-nums', margin < 0 && 'text-err')}
                >
                  {formatPercent(margin)}
                </span>
                {plan != null ? (
                  <span
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-xs font-medium',
                      below ? 'bg-err-bg text-err' : 'bg-ok-bg text-ok',
                    )}
                  >
                    {below ? 'Di bawah rencana' : 'Sesuai rencana'}
                  </span>
                ) : null}
              </div>
              <div
                className="relative col-span-2 h-2 rounded-full"
                style={{ background: chartColor.track }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(0, Math.min(100, margin))}%`,
                    minWidth: margin > 0 ? 4 : 0,
                    background: below ? chartColor.out : chartColor.in,
                  }}
                />
                {plan != null ? (
                  <span
                    aria-hidden="true"
                    title={`Rencana ${formatPercent(plan)}`}
                    className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
                    style={{ left: `${Math.max(0, Math.min(100, plan))}%` }}
                  />
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      {hasPlan ? (
        <p className="mt-4 flex items-center gap-1.5 text-[11px] text-faint">
          <span aria-hidden="true" className="inline-block h-3 w-0.5 rounded-full bg-foreground" />
          Garis tegak = margin rencana dari estimasi HPP
        </p>
      ) : null}
    </>
  )
}
