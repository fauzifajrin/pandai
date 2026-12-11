import { formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { Link } from '@tanstack/react-router'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import {
  CashFlowChart,
  chartColor,
  compactRupiah,
  type FlowPoint,
  formatPercent,
  longMonth,
  RankedBars,
  Swatch,
  shortMonth,
} from '@/components/charts'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { type CashBook, shortDate } from '@/lib/cash'
import { cn } from '@/lib/utils'

type Row = CashBook['rows'][number]
type Direction = Row['direction']
export type CashSearch = {
  akun?: string
  bulan?: string
  proyek?: string
  kategori?: string
  vendor?: string
}

/** Moving money between own accounts is income or spending only in one account's book. */
const counted = (rows: Row[], single: boolean) =>
  single ? rows : rows.filter((r) => !r.transferId)
const signed = (r: Row) => (r.direction === 'in' ? Number(r.amount) : -Number(r.amount))

const shortMonths = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
]
const dayTitle = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** "Nov", or "1–11 Nov" when the running month is set against the same days before. */
function comparedLabel(previous: NonNullable<CashBook['summary']['previous']>) {
  const month = shortMonths[Number(previous.month.slice(5, 7)) - 1] ?? previous.month
  const to = Number(previous.to.slice(8, 10))
  return to < lastDay(previous.month) ? `1–${to} ${month}` : month
}

/** Remembers whether a part of the page is open, per browser. */
export function useStoredFlag(key: string, initial: boolean) {
  const [value, setValue] = useState(() => {
    try {
      const stored = localStorage.getItem(key)
      return stored === null ? initial : stored === '1'
    } catch {
      return initial
    }
  })
  const set = (next: boolean) => {
    setValue(next)
    try {
      localStorage.setItem(key, next ? '1' : '0')
    } catch {
      // Private mode: just don't remember.
    }
  }
  return [value, set] as const
}

/** The period in four figures, each with what it's made of or how it moved. */
export function CashStats({ book, single }: { book: CashBook; single: boolean }) {
  const { summary, period } = book
  const rows = counted(book.rows, single)
  const count = (direction: Direction) => rows.filter((r) => r.direction === direction).length
  const balance =
    summary.opening !== null && summary.closing !== null
      ? { opening: summary.opening, closing: summary.closing }
      : null
  const flowNote = (direction: Direction, now: string) => (
    <>
      <span className="block">{count(direction)} transaksi</span>
      {summary.previous ? (
        <Change
          now={Number(now)}
          before={Number(direction === 'in' ? summary.previous.totalIn : summary.previous.totalOut)}
          compared={comparedLabel(summary.previous)}
        />
      ) : null}
    </>
  )

  return (
    <Card
      className={cn(
        'mb-5 grid grid-cols-2 divide-divider sm:divide-x',
        balance ? 'sm:grid-cols-4' : 'sm:grid-cols-3',
      )}
    >
      {balance ? (
        <Stat
          label={single ? 'Saldo awal' : 'Saldo awal semua akun'}
          note={period ? `Per ${shortDate(period.from)}` : null}
        >
          {formatRupiah(balance.opening)}
        </Stat>
      ) : null}
      <Stat label="Masuk" tone="ok" note={flowNote('in', summary.totalIn)}>
        {formatRupiah(summary.totalIn)}
      </Stat>
      <Stat label="Keluar" tone="err" note={flowNote('out', summary.totalOut)}>
        {formatRupiah(summary.totalOut)}
      </Stat>
      {balance ? (
        <Stat label="Saldo akhir" note={<BalanceChange {...balance} />}>
          {formatRupiah(balance.closing)}
        </Stat>
      ) : (
        <Stat
          label="Selisih"
          note={`${rows.length} transaksi`}
          className="col-span-2 sm:col-span-1"
        >
          {formatRupiah(Number(summary.totalIn) - Number(summary.totalOut))}
        </Stat>
      )}
    </Card>
  )
}

function Stat({
  label,
  tone,
  note,
  className,
  children,
}: {
  label: string
  tone?: 'ok' | 'err'
  note?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('min-w-0 px-5 py-3.5', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          'mt-0.5 truncate text-[15px] font-semibold tabular-nums',
          tone === 'ok' && 'text-ok',
          tone === 'err' && 'text-err',
        )}
      >
        {children}
      </div>
      {note ? <div className="mt-1 text-xs text-faint">{note}</div> : null}
    </div>
  )
}

function Trend({ up, children }: { up: boolean; children: ReactNode }) {
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className="flex items-center gap-1">
      <Icon className="size-3.5 flex-none" aria-hidden="true" />
      <span className="truncate">{children}</span>
    </span>
  )
}

/** "Naik 12% dari Nov": against the month before, in plain words. */
function Change({ now, before, compared }: { now: number; before: number; compared: string }) {
  if (before === 0) return <span className="block truncate">{compared}: Rp 0</span>
  const percent = ((now - before) / before) * 100
  if (Math.abs(percent) < 0.05)
    return <span className="block truncate">Sama dengan {compared}</span>
  return (
    <span title={`${compared}: ${formatRupiah(before)}`}>
      <Trend up={percent > 0}>
        {percent > 0 ? 'Naik' : 'Turun'} {formatPercent(Math.abs(percent))} dari {compared}
      </Trend>
    </span>
  )
}

function BalanceChange({ opening, closing }: { opening: string; closing: string }) {
  const change = Number(closing) - Number(opening)
  if (change === 0) return <span>Tidak berubah</span>
  return (
    <Trend up={change > 0}>
      {change > 0 ? 'Naik' : 'Turun'} {formatRupiah(Math.abs(change))}
    </Trend>
  )
}

type Flow = {
  points: FlowPoint[]
  daily: boolean
  /** End-of-day balance per point, when the book has one. */
  balances: number[] | null
}

/** Per day of the month up to today (or the last entry), or per month for all time. */
function flowOf(book: CashBook, rows: Row[]): Flow {
  const sum = (match: (r: Row) => boolean, direction: Direction) =>
    rows
      .filter((r) => r.direction === direction && match(r))
      .reduce((total, r) => total + Number(r.amount), 0)

  if (book.period) {
    const { month, to } = book.period
    const today = todayIn()
    // The running month up to today, or to an entry dated later. ISO dates sort as text.
    const end = to <= today ? to : ([today, ...book.rows.map((r) => r.date)].sort().at(-1) ?? today)
    const days = Math.max(1, Number(end.slice(8, 10)))
    const keys = Array.from(
      { length: days },
      (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
    )
    const points = keys.map((key) => ({
      key,
      in: sum((r) => r.date === key, 'in'),
      out: sum((r) => r.date === key, 'out'),
    }))
    let balances: number[] | null = null
    if (book.summary.opening !== null) {
      // Transfers between own accounts cancel out across all accounts, so every row counts.
      let running = Number(book.summary.opening)
      balances = keys.map((key) => {
        running += book.rows.filter((r) => r.date === key).reduce((t, r) => t + signed(r), 0)
        return running
      })
    }
    return { points, daily: true, balances }
  }

  const months = rows.map((r) => r.date.slice(0, 7)).sort()
  const first = months[0]
  const last = months.at(-1)
  const keys: string[] = []
  if (first && last) {
    for (let key = first; key <= last; ) {
      keys.push(key)
      const [y, m] = key.split('-').map(Number) as [number, number]
      key = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7)
    }
  }
  return {
    points: keys.map((key) => ({
      key,
      in: sum((r) => r.date.startsWith(key), 'in'),
      out: sum((r) => r.date.startsWith(key), 'out'),
    })),
    daily: false,
    balances: null,
  }
}

/**
 * The period at a glance under the figures: money in and out per day with the
 * balance it left, the biggest entries, and where the money came from and went.
 */
export function CashInsights({
  book,
  single,
  search,
  linkRows,
}: {
  book: CashBook
  single: boolean
  search: CashSearch
  linkRows: boolean
}) {
  const rows = counted(book.rows, single)
  if (rows.length === 0) return null
  return (
    <div className="mb-5 grid gap-4">
      <FlowCard book={book} rows={rows} linkRows={linkRows} />
      {/* Filtered to one category, a breakdown by category says nothing new. */}
      {search.kategori ? null : (
        <div className="grid gap-4 lg:grid-cols-2">
          <CategoryCard rows={rows} direction="out" search={search} />
          <CategoryCard rows={rows} direction="in" search={search} />
        </div>
      )}
    </div>
  )
}

function FlowCard({
  book,
  rows,
  linkRows,
  className,
}: {
  book: CashBook
  rows: Row[]
  linkRows: boolean
  className?: string
}) {
  const flow = flowOf(book, rows)
  const biggest = (direction: Direction) =>
    rows
      .filter((r) => r.direction === direction)
      .reduce<Row | null>(
        (top, r) => (!top || Number(r.amount) > Number(top.amount) ? r : top),
        null,
      )
  const lowest = flow.balances
    ? flow.balances.reduce((low, value, i) => (value < low.value ? { value, i } : low), {
        value: Number.POSITIVE_INFINITY,
        i: 0,
      })
    : null
  const topOut = biggest('out')
  const topIn = biggest('in')

  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader className="border-0 pb-0">
        <div>
          <CardTitle>{flow.daily ? 'Arus kas harian' : 'Arus kas per bulan'}</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            Arahkan ke kolom untuk melihat angkanya{flow.balances ? ' dan saldonya' : ''}.
          </p>
        </div>
        <ul className="flex items-center gap-4 text-[13px] text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <Swatch color={chartColor.in} />
            Masuk
          </li>
          <li className="flex items-center gap-1.5">
            <Swatch color={chartColor.out} />
            Keluar
          </li>
        </ul>
      </CardHeader>
      <div className="flex-1 px-5 pt-4 pb-2">
        <CashFlowChart
          data={flow.points}
          plotHeight={170}
          {...(flow.daily
            ? {
                axisLabel: (key: string) => String(Number(key.slice(8, 10))),
                title: (key: string) => dayTitle.format(new Date(`${key}T00:00:00Z`)),
                labelFrom: 'start' as const,
                labelGap: 22,
              }
            : { axisLabel: shortMonth, title: longMonth })}
          extraRows={
            flow.balances
              ? (i) => [{ label: 'Saldo', value: formatRupiah(flow.balances?.[i] ?? 0) }]
              : undefined
          }
        />
      </div>
      <dl className="grid gap-x-6 gap-y-3 border-t border-divider px-5 py-3.5 sm:grid-cols-3">
        {lowest && flow.points[lowest.i] ? (
          <Fact label="Saldo terendah">
            <span className="font-semibold text-foreground tabular-nums">
              {formatRupiah(lowest.value)}
            </span>
            <span className="text-faint"> · {shortDate(flow.points[lowest.i]?.key ?? '')}</span>
          </Fact>
        ) : null}
        {topOut ? (
          <Fact label="Pengeluaran terbesar">
            <Entry row={topOut} link={linkRows} />
          </Fact>
        ) : null}
        {topIn ? (
          <Fact label="Pemasukan terbesar">
            <Entry row={topIn} link={linkRows} />
          </Fact>
        ) : null}
      </dl>
    </Card>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-[13px]">{children}</dd>
    </div>
  )
}

function Entry({ row, link }: { row: Row; link: boolean }) {
  const amount = (
    <span className="font-semibold text-foreground tabular-nums">{formatRupiah(row.amount)}</span>
  )
  const what = (
    <span className="text-faint">
      {' '}
      · {row.description} · {shortDate(row.date)}
    </span>
  )
  return link ? (
    <Link
      to="/kas/$id"
      params={{ id: row.id }}
      title={row.description}
      className="hover:underline hover:decoration-faint"
    >
      {amount}
      {what}
    </Link>
  ) : (
    <span title={row.description}>
      {amount}
      {what}
    </span>
  )
}

type Group = { key: string; name: string; amount: number; categoryId: string | null }

/** Totals per category, largest first; transfers and uncategorised rows as their own lines. */
function groupsOf(rows: Row[], direction: Direction) {
  const groups = new Map<string, Group>()
  for (const r of rows) {
    if (r.direction !== direction) continue
    const [key, name, categoryId] = r.transferId
      ? ['transfer', direction === 'in' ? 'Transfer dari akun lain' : 'Transfer ke akun lain', null]
      : r.category
        ? [r.category.id, r.category.name, r.category.id]
        : ['none', 'Tanpa kategori', null]
    const group = groups.get(key) ?? { key, name, amount: 0, categoryId }
    group.amount += Number(r.amount)
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount)
}

function CategoryCard({
  rows,
  direction,
  search,
}: {
  rows: Row[]
  direction: Direction
  search: CashSearch
}) {
  const own = rows.filter((r) => r.direction === direction)
  const total = own.reduce((t, r) => t + Number(r.amount), 0)
  const forProjects =
    direction === 'out' ? own.filter((r) => r.project).reduce((t, r) => t + Number(r.amount), 0) : 0
  return (
    <Card className="flex flex-col">
      <CardHeader className="border-0 pb-0">
        <div>
          <CardTitle>{direction === 'out' ? 'Uang keluar untuk' : 'Uang masuk dari'}</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            {own.length
              ? `Per kategori, total ${compactRupiah(total)}. Pilih kategori untuk melihat transaksinya.`
              : 'Per kategori.'}
          </p>
        </div>
      </CardHeader>
      <div className="flex-1 px-5 py-4">
        <Breakdown
          rows={own}
          direction={direction}
          limit={5}
          search={search}
          footer={
            forProjects > 0 ? (
              <>
                {formatPercent((forProjects / total) * 100)} untuk proyek (
                {compactRupiah(forProjects)}), sisanya {compactRupiah(total - forProjects)}{' '}
                operasional.
              </>
            ) : null
          }
        />
      </div>
    </Card>
  )
}

function Breakdown({
  rows,
  direction,
  limit,
  search,
  footer,
}: {
  rows: Row[]
  direction: Direction
  limit: number
  search: CashSearch
  footer?: ReactNode
}) {
  const groups = groupsOf(rows, direction)
  const total = groups.reduce((t, g) => t + g.amount, 0)
  // A long tail folds into one line instead of crowding the list.
  const shown = groups.length > limit + 1 ? groups.slice(0, limit) : groups
  const rest = groups.slice(shown.length)
  return (
    <>
      {groups.length ? (
        <RankedBars
          color={direction === 'in' ? chartColor.in : chartColor.out}
          total={total}
          rows={[
            ...shown.map((g) => ({
              key: g.key,
              name: g.name,
              amount: g.amount,
              label: g.categoryId ? (
                <Link
                  to="/kas"
                  search={{ ...search, kategori: g.categoryId }}
                  className="hover:text-accent-foreground hover:underline"
                >
                  {g.name}
                </Link>
              ) : undefined,
            })),
            ...(rest.length
              ? [
                  {
                    key: 'rest',
                    name: `${rest.length} kategori lain`,
                    amount: rest.reduce((t, g) => t + g.amount, 0),
                  },
                ]
              : []),
          ]}
        />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Belum ada uang {direction === 'in' ? 'masuk' : 'keluar'} di sini.
        </p>
      )}
      {footer ? (
        <p className="mt-4 border-t border-divider pt-3 text-xs text-faint">{footer}</p>
      ) : null}
    </>
  )
}
