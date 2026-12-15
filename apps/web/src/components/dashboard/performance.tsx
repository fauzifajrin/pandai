import { formatRupiah } from '@fabrikasi/core/money'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { FileSpreadsheet } from 'lucide-react'
import {
  CashFlowChart,
  type CashMonth,
  chartColor,
  compactRupiah,
  formatPercent,
  longMonth,
  Meter,
  periodLabel,
  RankedBars,
  SegmentedBar,
  Swatch,
} from '@/components/charts'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { type DashboardPeriod, type DashboardTrend, dashboardTrendQuery } from '@/lib/dashboard'
import { downloadXlsx } from '@/lib/excel'
import { cn } from '@/lib/utils'

const periods: { value: DashboardPeriod; label: string }[] = [
  { value: '6', label: '6 bulan' },
  { value: '12', label: '12 bulan' },
]

/** Money in and out, where it went and how quotes ended, over one period chosen above them. */
export function Performance({
  period,
  onPeriod,
}: {
  period: DashboardPeriod
  onPeriod: (period: DashboardPeriod) => void
}) {
  const { data, isPlaceholderData } = useQuery(dashboardTrendQuery(period))
  const months = data?.cash?.months
  const range = months?.length
    ? periodLabel(months[0]?.month ?? '', months.at(-1)?.month ?? '')
    : null

  return (
    <section aria-labelledby="dashboard-performance" className="mb-8">
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="dashboard-performance" className="text-base font-semibold">
          Kinerja
        </h2>
        <fieldset className="flex rounded-lg bg-chrome/70 p-0.5">
          <legend className="sr-only">Periode</legend>
          {periods.map((p) => (
            <button
              key={p.value}
              type="button"
              aria-pressed={period === p.value}
              onClick={() => onPeriod(p.value)}
              className={cn(
                'rounded-md px-3 py-1 text-[13px] font-medium',
                period === p.value
                  ? 'bg-card text-foreground shadow-card'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {p.label}
            </button>
          ))}
        </fieldset>
        {range ? <span className="text-[13px] text-faint">{range}</span> : null}
      </div>
      {data ? (
        <div
          className={cn(
            'grid gap-5 transition-opacity lg:grid-cols-3',
            isPlaceholderData && 'opacity-60',
          )}
        >
          {data.cash ? <CashFlowCard cash={data.cash} /> : null}
          {data.cash ? <SpendingCard cash={data.cash} /> : null}
          {data.quotes ? (
            <QuotesCard quotes={data.quotes} from={data.from} today={data.today} />
          ) : null}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3" aria-busy="true">
          <Card className="h-[340px] animate-pulse bg-subtle/60 lg:col-span-2" />
          <Card className="h-[340px] animate-pulse bg-subtle/60" />
        </div>
      )}
    </section>
  )
}

type Cash = NonNullable<DashboardTrend['cash']>

function Figure({
  label,
  value,
  color,
  tone,
  className,
}: {
  label: string
  value: string
  color?: string
  tone?: 'ok' | 'err'
  className?: string
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
        {color ? <Swatch color={color} /> : null}
        {label}
      </div>
      <div
        className={cn(
          'mt-0.5 text-lg font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums',
          tone === 'ok' && 'text-ok',
          tone === 'err' && 'text-err',
        )}
      >
        {value}
      </div>
    </div>
  )
}

function CashFlowCard({ cash }: { cash: Cash }) {
  const net = Number(cash.net)
  const empty = Number(cash.totalIn) === 0 && Number(cash.totalOut) === 0
  return (
    <Card className="overflow-hidden lg:col-span-2">
      <CardHeader className="border-0 pb-0">
        <div>
          <CardTitle>Arus kas</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            Uang masuk dan keluar per bulan, tanpa transfer antar akun.
          </p>
        </div>
        <Link to="/kas" className="text-[13px] font-medium text-accent-foreground">
          Buka kas
        </Link>
      </CardHeader>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 pt-4 sm:grid-cols-3">
        <Figure label="Masuk" value={compactRupiah(Number(cash.totalIn))} color={chartColor.in} />
        <Figure
          label="Keluar"
          value={compactRupiah(Number(cash.totalOut))}
          color={chartColor.out}
        />
        <Figure
          label="Selisih"
          className="col-span-2 sm:col-span-1"
          value={`${net > 0 ? '+' : ''}${compactRupiah(net)}`}
          tone={net > 0 ? 'ok' : net < 0 ? 'err' : undefined}
        />
      </div>
      <div className="relative px-5 pt-4 pb-2">
        <CashFlowChart data={cash.months.map((m) => ({ key: m.month, in: m.in, out: m.out }))} />
        {empty ? (
          <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-muted-foreground">
            Belum ada transaksi kas di periode ini.
          </p>
        ) : null}
      </div>
      <CashTable months={cash.months} />
    </Card>
  )
}

/** The chart's numbers as a table, for reading without hovering and for Excel. */
function CashTable({ months }: { months: CashMonth[] }) {
  return (
    <details className="group border-t border-divider">
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-2.5 text-[13px] font-medium text-muted-foreground hover:text-foreground">
        <span>
          <span className="group-open:hidden">Rincian per bulan</span>
          <span className="hidden group-open:inline">Sembunyikan tabel</span>
        </span>
      </summary>
      <div className="overflow-x-auto px-5 pb-4">
        <table className="w-full min-w-[420px] text-[13px]">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="py-1.5 text-left font-medium">
                Bulan
              </th>
              <th scope="col" className="py-1.5 text-right font-medium">
                Masuk
              </th>
              <th scope="col" className="py-1.5 text-right font-medium">
                Keluar
              </th>
              <th scope="col" className="py-1.5 text-right font-medium">
                Selisih
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {months.map((m) => {
              const net = Number(m.in) - Number(m.out)
              return (
                <tr key={m.month} className="border-t border-divider">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    <Link
                      to="/kas"
                      search={{ periode: m.month }}
                      className="text-accent-foreground hover:underline"
                    >
                      {longMonth(m.month)}
                    </Link>
                  </th>
                  <td className="py-1.5 text-right">{formatRupiah(m.in)}</td>
                  <td className="py-1.5 text-right">{formatRupiah(m.out)}</td>
                  <td className={cn('py-1.5 text-right', net < 0 && 'text-err')}>
                    {formatRupiah(net)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <Button
          size="sm"
          variant="ghost"
          className="mt-2 -ml-2"
          onClick={() =>
            void downloadXlsx(
              'Arus kas per bulan.xlsx',
              [
                { header: 'Bulan', width: 18 },
                { header: 'Masuk', width: 18 },
                { header: 'Keluar', width: 18 },
                { header: 'Selisih', width: 18 },
              ],
              months.map((m) => [
                longMonth(m.month),
                Number(m.in),
                Number(m.out),
                Number(m.in) - Number(m.out),
              ]),
            )
          }
        >
          <FileSpreadsheet aria-hidden="true" />
          Excel
        </Button>
      </div>
    </details>
  )
}

function SpendingCard({ cash }: { cash: Cash }) {
  const total = Number(cash.totalOut)
  return (
    <Card className="flex flex-col">
      <CardHeader className="border-0 pb-0">
        <div>
          <CardTitle>Pengeluaran terbesar</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            Per kategori, total {compactRupiah(total)}.
          </p>
        </div>
      </CardHeader>
      <div className="flex-1 px-5 py-4">
        {cash.categories.length ? (
          <RankedBars
            color={chartColor.out}
            total={total}
            rows={cash.categories.map((c) => ({ name: c.name, amount: Number(c.amount) }))}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Belum ada pengeluaran di periode ini.
          </p>
        )}
      </div>
    </Card>
  )
}

type Quotes = NonNullable<DashboardTrend['quotes']>

// Each outcome opens the same quotes in the list, so the two can be reconciled.
const outcomes = [
  { key: 'accepted', label: 'Diterima', color: chartColor.in, search: { status: 'accepted' } },
  {
    key: 'waiting',
    label: 'Menunggu jawaban',
    color: chartColor.waiting,
    search: { status: 'sent', berlaku: 'masih' },
  },
  {
    key: 'expired',
    label: 'Lewat masa berlaku',
    color: chartColor.expired,
    search: { status: 'sent', berlaku: 'lewat' },
  },
  { key: 'rejected', label: 'Ditolak', color: chartColor.rejected, search: { status: 'rejected' } },
] as const

function QuotesCard({ quotes, from, today }: { quotes: Quotes; from: string; today: string }) {
  const dates = { dari: from, sampai: today }
  const winRate = quotes.winRate === null ? null : Number(quotes.winRate)
  return (
    <Card className="lg:col-span-3">
      <CardHeader className="border-0 pb-0">
        <div>
          <CardTitle>Penawaran</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            Penawaran yang diterbitkan di periode ini dan hasilnya.
          </p>
        </div>
        <Link
          to="/penawaran"
          search={dates}
          className="text-[13px] font-medium text-accent-foreground"
        >
          Lihat rincian periode ini
        </Link>
      </CardHeader>
      {quotes.count === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          Belum ada penawaran terkirim di periode ini
          {quotes.drafts ? `, ada ${quotes.drafts} draft belum dikirim` : ''}.
        </p>
      ) : (
        <div className="grid gap-6 px-5 py-4 md:grid-cols-[1fr_minmax(0,280px)] md:gap-10">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-semibold tracking-[-0.02em]">
                {compactRupiah(Number(quotes.amount))}
              </span>
              <span className="text-[13px] text-muted-foreground">
                dari {quotes.count} penawaran terkirim
              </span>
            </div>
            <div className="mt-3" />
            <SegmentedBar
              label="Nilai penawaran per hasil"
              parts={outcomes.map((o) => ({
                key: o.key,
                label: o.label,
                color: o.color,
                value: Number(quotes.byOutcome[o.key].amount),
              }))}
            />
            <ul className="mt-3 grid gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2">
              {outcomes.map((o) => {
                const row = quotes.byOutcome[o.key]
                return (
                  <li key={o.key} className="flex items-center gap-2">
                    <Swatch color={o.color} />
                    <Link
                      to="/penawaran"
                      search={{ ...dates, ...o.search }}
                      className="min-w-0 flex-1 truncate hover:underline"
                    >
                      {o.label}
                      <span className="ml-1.5 text-faint">{row.count}</span>
                    </Link>
                    <span className="font-medium tabular-nums">
                      {compactRupiah(Number(row.amount))}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
          <div className="md:border-l md:border-divider md:pl-10">
            <div className="text-[13px] text-muted-foreground">Tingkat menang</div>
            <div className="mt-0.5 text-2xl font-semibold tracking-[-0.02em]">
              {winRate === null ? '—' : formatPercent(winRate)}
            </div>
            <Meter className="mt-2" value={winRate ?? 0} label="Tingkat menang penawaran" />
            <p className="mt-2 text-[13px] text-muted-foreground">
              {quotes.decided
                ? `${quotes.byOutcome.accepted.count} diterima dari ${quotes.decided} penawaran yang sudah ada hasilnya atau lewat masa berlaku.`
                : 'Belum ada penawaran yang diputuskan.'}
            </p>
            {quotes.drafts ? (
              <p className="mt-1 text-[13px] text-faint">{quotes.drafts} draft belum dikirim.</p>
            ) : null}
          </div>
        </div>
      )}
    </Card>
  )
}
