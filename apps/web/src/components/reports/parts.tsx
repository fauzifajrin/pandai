import { formatRupiah } from '@fabrikasi/core/money'
import { Link, type LinkProps } from '@tanstack/react-router'
import { ArrowRight, Lightbulb, TrendingDown, TrendingUp } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { chartColor, compactRupiah, formatPercent, shortMonth } from '@/components/charts'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

/*
 * Pieces of the reports page. Colours come from the dashboard's checked pair
 * (navy for money in and the headline series, orange for money out); up and
 * down always carry an arrow and a word, never colour alone.
 */

const shortDate = (date: string) => `${Number(date.slice(8, 10))} ${shortMonth(date.slice(0, 7))}`

/** "1–14 Des", or "1 Okt – 14 Des" across months. */
export function rangeLabel(from: string, to: string) {
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${Number(from.slice(8, 10))}–${shortDate(to)}`
    : `${shortDate(from)} – ${shortDate(to)}`
}

export type Format = 'rupiah' | 'count' | 'percent' | 'days'

export function formatValue(value: number | null, format: Format) {
  if (value == null) return '–'
  if (format === 'rupiah') return compactRupiah(value)
  if (format === 'percent') return formatPercent(value)
  if (format === 'days')
    return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(value)} hari`
  return new Intl.NumberFormat('id-ID').format(value)
}

/**
 * Change against the period before. Percentages change in points; other
 * values in percent. `better` says which way is good, so the tone follows it.
 */
export function change(
  current: number | null,
  previous: number | null,
  format: Format,
  better: 'up' | 'down' = 'up',
) {
  if (current == null || previous == null) return null
  const diff = current - previous
  if (diff === 0) return { text: 'sama', tone: 'flat' as const, up: false }
  const up = diff > 0
  const text =
    format === 'percent'
      ? `${up ? '+' : '−'}${formatPercent(Math.abs(diff)).replace('%', ' poin')}`
      : previous === 0
        ? up
          ? 'baru'
          : '−100%'
        : `${up ? '+' : '−'}${formatPercent(Math.abs((diff / Math.abs(previous)) * 100))}`
  return { text, tone: up === (better === 'up') ? ('good' as const) : ('bad' as const), up }
}

export function DeltaPill({ delta }: { delta: ReturnType<typeof change> }) {
  if (!delta) return null
  const Icon = delta.up ? TrendingUp : TrendingDown
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums',
        delta.tone === 'good' && 'bg-ok-bg text-ok',
        delta.tone === 'bad' && 'bg-err-bg text-err',
        delta.tone === 'flat' && 'bg-neutral-bg text-neutral',
      )}
    >
      {delta.tone === 'flat' ? null : <Icon className="size-3.5" aria-hidden="true" />}
      {delta.text}
    </span>
  )
}

/** A small line with a soft fill, last point marked; for the trend under a headline number. */
export function Sparkline({
  points,
  label,
  format,
}: {
  points: { month: string; value: number | null }[]
  label: string
  format: Format
}) {
  const [active, setActive] = useState<number | null>(null)
  const width = 240
  const height = 48
  const values = points.map((p) => p.value ?? 0)
  const max = Math.max(...values, 0)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const x = (i: number) =>
    points.length > 1 ? (i / (points.length - 1)) * (width - 8) + 4 : width / 2
  const y = (v: number) => height - 4 - ((v - min) / span) * (height - 10)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('')
  const last = values.length - 1
  const shown = active ?? last
  const point = points[shown]
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="h-12 w-full overflow-visible"
        role="img"
        aria-label={`${label}: ${points.map((p) => `${shortMonth(p.month)} ${formatValue(p.value, format)}`).join(', ')}`}
        onPointerLeave={() => setActive(null)}
      >
        <path
          d={`${line}L${x(last)},${height}L${x(0)},${height}Z`}
          fill={chartColor.in}
          opacity={0.08}
        />
        <path
          d={line}
          fill="none"
          stroke={chartColor.in}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
        {points.map((p, i) => (
          <rect
            key={p.month}
            x={x(i) - width / points.length / 2}
            y={0}
            width={width / points.length}
            height={height}
            fill="transparent"
            onPointerEnter={() => setActive(i)}
          />
        ))}
      </svg>
      {point ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card"
          style={{
            left: `${(x(shown) / width) * 100}%`,
            top: `${(y(values[shown] ?? 0) / height) * 100}%`,
            background: chartColor.in,
          }}
        />
      ) : null}
      <div className="mt-1 flex justify-between text-[11px] text-faint">
        <span>{shortMonth(points[0]?.month ?? '')}</span>
        <span className="tabular-nums">
          {point ? `${shortMonth(point.month)} · ${formatValue(point.value, format)}` : ''}
        </span>
      </div>
    </div>
  )
}

/** A headline number with its change and a trend line, as in an analytics strip. */
export function KpiCard({
  label,
  icon,
  value,
  unit,
  delta,
  note,
  trend,
  format,
}: {
  label: string
  icon: ReactNode
  value: string
  unit?: string
  delta: ReturnType<typeof change>
  note: string
  trend: { month: string; value: number | null }[]
  format: Format
}) {
  return (
    <Card className="flex flex-col gap-2 p-5">
      <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
        <span className="flex size-6 items-center justify-center rounded-md bg-accent text-accent-foreground [&_svg]:size-3.5">
          {icon}
        </span>
        {label}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[26px] leading-tight font-semibold tracking-[-0.02em] tabular-nums">
          {value}
        </span>
        {unit ? <span className="text-[13px] text-faint">{unit}</span> : null}
        <DeltaPill delta={delta} />
      </div>
      <p className="text-xs text-faint">{note}</p>
      <div className="mt-auto pt-1">
        <Sparkline points={trend} label={label} format={format} />
      </div>
    </Card>
  )
}

/** A share out of 100 on a three-quarter ring, the number in its middle. */
export function Gauge({ value, label }: { value: number | null; label: string }) {
  const r = 52
  const circumference = 2 * Math.PI * r
  const arc = circumference * 0.75
  const filled = value == null ? 0 : (Math.max(0, Math.min(100, value)) / 100) * arc
  return (
    <div className="relative mx-auto w-[150px]">
      <svg
        viewBox="0 0 140 140"
        className="w-full"
        role="img"
        aria-label={`${label}: ${formatValue(value, 'percent')}`}
      >
        <g transform="rotate(135 70 70)">
          <circle
            cx={70}
            cy={70}
            r={r}
            fill="none"
            stroke={chartColor.track}
            strokeWidth={10}
            strokeLinecap="round"
            strokeDasharray={`${arc} ${circumference}`}
          />
          {filled > 0 ? (
            <circle
              cx={70}
              cy={70}
              r={r}
              fill="none"
              stroke={chartColor.in}
              strokeWidth={10}
              strokeLinecap="round"
              strokeDasharray={`${filled} ${circumference}`}
            />
          ) : null}
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pb-2">
        <span className="text-[32px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
          {value == null ? '–' : Math.round(value)}
        </span>
        <span className="mt-1 text-xs text-faint">
          {value == null ? 'belum ada data' : 'dari 100'}
        </span>
      </div>
    </div>
  )
}

export function CardHead({ icon, title, note }: { icon: ReactNode; title: string; note?: string }) {
  return (
    <div className="mb-4 flex items-start gap-2">
      <span className="mt-px flex size-6 flex-none items-center justify-center rounded-md border border-chrome text-muted-foreground [&_svg]:size-3.5">
        {icon}
      </span>
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold">{title}</h3>
        {note ? <p className="text-xs text-faint">{note}</p> : null}
      </div>
    </div>
  )
}

/** The headline share with what sits under and over it. */
export function ScoreCard({
  icon,
  title,
  note,
  value,
  foot,
}: {
  icon: ReactNode
  title: string
  note: string
  value: number | null
  foot: { label: string; value: string; tone?: 'good' | 'bad' }[]
}) {
  return (
    <Card className="flex flex-col p-5">
      <CardHead icon={icon} title={title} note={note} />
      <Gauge value={value} label={title} />
      <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-divider pt-3 text-center">
        {foot.map((f) => (
          <div key={f.label}>
            <dt className="text-[11px] text-faint">{f.label}</dt>
            <dd
              className={cn(
                'text-[13px] font-semibold tabular-nums',
                f.tone === 'good' && 'text-ok',
                f.tone === 'bad' && 'text-err',
              )}
            >
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

export type Measure = {
  label: string
  note?: string
  current: number | null
  previous: number | null
  format: Format
  better?: 'up' | 'down'
}

/**
 * Each measure as a bar for this period with a tick where the period before
 * ended, and a label saying which way it went.
 */
export function MeasureList({
  measures,
  previousLabel,
}: {
  measures: Measure[]
  previousLabel: string
}) {
  return (
    <>
      <ul className="grid gap-4">
        {measures.map((m) => {
          const max = Math.max(m.current ?? 0, m.previous ?? 0)
          const width = max > 0 ? ((m.current ?? 0) / max) * 100 : 0
          const tick = max > 0 && m.previous != null ? (m.previous / max) * 100 : null
          const delta = change(m.current, m.previous, m.format, m.better)
          return (
            <li
              key={m.label}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5"
            >
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium">{m.label}</div>
                {m.note ? <div className="truncate text-[11px] text-faint">{m.note}</div> : null}
              </div>
              <div className="flex items-center gap-2 justify-self-end">
                <span className="text-[13px] font-semibold tabular-nums">
                  {formatValue(m.current, m.format)}
                </span>
                <DeltaPill delta={delta} />
              </div>
              <div
                className="relative col-span-2 h-2 rounded-full"
                style={{ background: chartColor.track }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${width}%`,
                    minWidth: width > 0 ? 4 : 0,
                    background: chartColor.in,
                  }}
                />
                {tick != null ? (
                  <span
                    aria-hidden="true"
                    title={`${previousLabel}: ${formatValue(m.previous, m.format)}`}
                    className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
                    style={{ left: `${tick}%` }}
                  />
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-faint">
        <span aria-hidden="true" className="inline-block h-3 w-0.5 rounded-full bg-foreground" />
        Garis tegak = {previousLabel}
      </p>
    </>
  )
}

export type Gap = {
  key: string
  title: string
  note: string
  count: number
  amount: string | null
  likely?: string | null
  step: string
  link: LinkProps
}

/** What can still be closed, biggest money first, each with the page to close it on. */
export function GapTable({
  title,
  icon,
  gaps,
  showLikely,
}: {
  title: string
  icon: ReactNode
  gaps: Gap[]
  showLikely?: boolean
}) {
  const open = gaps
    .filter((g) => g.count > 0)
    .sort((a, b) => Number(b.amount ?? 0) - Number(a.amount ?? 0) || b.count - a.count)
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 p-5 pb-3">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md border border-chrome text-muted-foreground [&_svg]:size-3.5">
            {icon}
          </span>
          <h3 className="text-[14px] font-semibold">{title}</h3>
        </div>
        <span className="rounded-md bg-subtle px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
          {open.length} celah
        </span>
      </div>
      {open.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          Tidak ada yang tertinggal. Semua beres untuk saat ini.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="border-y border-divider bg-subtle/60 text-left text-xs text-faint">
                <th className="px-5 py-2 font-medium">Celah</th>
                <th className="px-3 py-2 text-right font-medium">Jumlah</th>
                <th className="px-3 py-2 text-right font-medium">Nilai</th>
                {showLikely ? (
                  <th className="px-3 py-2 text-right font-medium">Peluang jadi</th>
                ) : null}
                <th className="px-5 py-2 text-right font-medium">Langkah</th>
              </tr>
            </thead>
            <tbody>
              {open.map((g) => (
                <tr key={g.key} className="border-b border-divider last:border-0">
                  <td className="px-5 py-3">
                    <div className="font-medium">{g.title}</div>
                    <div className="text-xs text-faint">{g.note}</div>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{g.count}</td>
                  <td
                    className="px-3 py-3 text-right font-medium whitespace-nowrap tabular-nums"
                    title={g.amount ? formatRupiah(g.amount) : undefined}
                  >
                    {g.amount ? compactRupiah(Number(g.amount)) : '–'}
                  </td>
                  {showLikely ? (
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums text-ok">
                      {g.likely ? `±${compactRupiah(Number(g.likely))}` : '–'}
                    </td>
                  ) : null}
                  <td className="px-5 py-3 text-right">
                    <Link {...g.link} className={buttonVariants({ size: 'sm' })}>
                      {g.step}
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/** What the period closed: a big count, a split bar and a short list. */
export function ClosedCard({
  title,
  icon,
  headline,
  unit,
  parts,
  note,
}: {
  title: string
  icon: ReactNode
  headline: string
  unit: string
  parts: { key: string; label: string; value: number; color: string; text: string }[]
  note: string
}) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  return (
    <Card className="flex flex-col p-5">
      <CardHead icon={icon} title={title} />
      <div className="flex items-baseline gap-2">
        <span className="text-[26px] leading-tight font-semibold tabular-nums">{headline}</span>
        <span className="text-[13px] text-faint">{unit}</span>
      </div>
      <div
        className="mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-divider"
        aria-hidden="true"
      >
        {total > 0
          ? parts
              .filter((p) => p.value > 0)
              .map((p) => (
                <span
                  key={p.key}
                  className="h-full"
                  style={{ width: `${(p.value / total) * 100}%`, background: p.color }}
                />
              ))
          : null}
      </div>
      <ul className="mt-3 grid gap-1.5 text-[13px]">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-[3px]"
                style={{ background: p.color }}
              />
              {p.label}
            </span>
            <span className="font-medium tabular-nums">{p.text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-auto pt-4 text-xs leading-relaxed text-faint">{note}</p>
    </Card>
  )
}

/** One plain sentence about the single step worth the most right now. */
export function Insight({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl border border-accent-tint bg-accent p-4 text-[13px] leading-relaxed text-accent-foreground">
      <Lightbulb className="mt-0.5 size-4 flex-none" aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

/**
 * Money in, each kind of spending stepping down from it, and what was kept:
 * a waterfall. Labels sit above each step.
 */
export function Waterfall({
  cashIn,
  steps,
  kept,
}: {
  cashIn: number
  steps: { name: string; amount: number }[]
  kept: number
}) {
  const bars: {
    key: string
    label: string
    top: number
    bottom: number
    text: string
    color: string
  }[] = []
  bars.push({
    key: 'in',
    label: 'Uang masuk',
    top: cashIn,
    bottom: 0,
    text: `+${compactRupiah(cashIn)}`,
    color: chartColor.in,
  })
  let level = cashIn
  for (const s of steps) {
    bars.push({
      key: s.name,
      label: s.name,
      top: level,
      bottom: level - s.amount,
      text: `−${compactRupiah(s.amount)}`,
      color: chartColor.out,
    })
    level -= s.amount
  }
  bars.push({
    key: 'kept',
    label: kept >= 0 ? 'Tersisa' : 'Minus',
    top: Math.max(kept, 0),
    bottom: Math.min(kept, 0),
    text: compactRupiah(kept),
    color: kept >= 0 ? chartColor.in : chartColor.out,
  })
  const high = Math.max(...bars.map((b) => Math.max(b.top, b.bottom)), 1)
  const low = Math.min(...bars.map((b) => Math.min(b.top, b.bottom)), 0)
  const span = high - low
  const chartHeight = 200
  const y = (v: number) => ((high - v) / span) * chartHeight
  return (
    <div className="overflow-x-auto">
      <div
        className="grid min-w-[560px] items-end gap-3"
        style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
        role="img"
        aria-label={bars.map((b) => `${b.label} ${b.text}`).join(', ')}
      >
        {bars.map((b) => {
          const top = y(Math.max(b.top, b.bottom))
          const height = Math.max(2, y(Math.min(b.top, b.bottom)) - top)
          return (
            <div key={b.key} className="relative" style={{ height: chartHeight + 24 }}>
              <span
                className="absolute inset-x-0 text-center text-[11px] font-semibold whitespace-nowrap tabular-nums"
                style={{ top: top }}
              >
                {b.text}
              </span>
              <span
                className="absolute inset-x-1.5 rounded-[4px]"
                style={{ top: top + 18, height, background: b.color }}
                title={`${b.label}: ${b.text}`}
              />
            </div>
          )
        })}
        {bars.map((b) => (
          <span
            key={`${b.key}-label`}
            className={cn(
              'truncate text-center text-xs text-muted-foreground',
              b.key === 'kept' && 'font-semibold text-foreground',
            )}
            title={b.label}
          >
            {b.label}
          </span>
        ))}
      </div>
      {low < 0 ? (
        <p className="mt-2 text-xs text-faint">
          Uang keluar lebih besar dari uang masuk di periode ini.
        </p>
      ) : null}
    </div>
  )
}
