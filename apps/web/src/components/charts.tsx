import { formatRupiah } from '@fabrikasi/core/money'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/*
 * Small hand-drawn charts for the dashboard. The colours were checked with the
 * data-viz palette rules on the white card: the brand's navy-blue and orange
 * stay apart for colour-blind readers and clear the contrast check, and the aging ramp is one hue,
 * light to dark.
 */
export const chartColor = {
  in: '#28609b',
  out: '#e36b2c',
  waiting: '#d99a00',
  expired: '#bcc4cc',
  rejected: '#7d8792',
  track: '#e4ecf5',
} as const

/** Not due yet in blue, then one orange ramp that darkens with age. */
export const agingColor = {
  current: chartColor.in,
  d1_30: '#f2a46e',
  d31_60: '#e36b2c',
  d61_90: '#b9481b',
  d90_plus: '#7f2f12',
} as const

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
const longMonths = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

const monthIndex = (month: string) => Number(month.slice(5, 7)) - 1
export const shortMonth = (month: string) => shortMonths[monthIndex(month)] ?? month
export const longMonth = (month: string) => `${longMonths[monthIndex(month)]} ${month.slice(0, 4)}`

/** "Jan – Des 2026", or "Jul 2025 – Des 2026" across years. */
export function periodLabel(first: string, last: string) {
  const [y1, y2] = [first.slice(0, 4), last.slice(0, 4)]
  return y1 === y2
    ? `${shortMonth(first)} – ${shortMonth(last)} ${y2}`
    : `${shortMonth(first)} ${y1} – ${shortMonth(last)} ${y2}`
}

const compactNumber = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })

/** "Rp 1,2 M", "Rp 350 jt", "Rp 12 rb"; without the prefix for axis ticks. */
export function compactRupiah(value: number, { prefix = true } = {}) {
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'M'],
    [1e6, 'jt'],
    [1e3, 'rb'],
  ]
  const unit = units.find(([size]) => abs >= size)
  const body = unit
    ? `${compactNumber.format(abs / unit[0])} ${unit[1]}`
    : compactNumber.format(abs)
  return `${sign}${prefix ? 'Rp ' : ''}${body}`
}

/** "14,6%" */
export const formatPercent = (value: number) =>
  `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(value)}%`

/** Round steps for an axis that reaches at least `max`. */
function axisTicks(max: number, count = 4) {
  if (max <= 0) return [0, 1]
  const raw = max / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const n = raw / magnitude
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * magnitude
  const ticks = [0]
  while ((ticks.at(-1) ?? 0) < max) ticks.push((ticks.at(-1) ?? 0) + step)
  return ticks
}

/** A column with a rounded data end and a square foot on the baseline. */
function columnPath(x: number, top: number, width: number, base: number) {
  const height = base - top
  if (height <= 0) return ''
  const r = Math.min(4, width / 2, height)
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${base}Z`
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

/** A key for a series: a filled square for bars and segments. */
export function Swatch({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block size-2.5 flex-none rounded-[3px]', className)}
      style={{ background: color }}
    />
  )
}

export type CashMonth = { month: string; in: string; out: string }
/** One column pair: a month ("2026-12") or a day ("2026-12-11") as the key. */
export type FlowPoint = { key: string; in: string | number; out: string | number }

const plotTop = 10
const axisBand = 24
const axisWidth = 46

/**
 * Money in and out per month (or per day) as paired columns on one axis.
 * Hovering or focusing a column pair shows both amounts and the difference,
 * plus any extra rows given for it.
 */
export function CashFlowChart({
  data,
  axisLabel = shortMonth,
  title = longMonth,
  labelFrom = 'end',
  labelGap = 30,
  plotHeight = 190,
  extraRows,
}: {
  data: FlowPoint[]
  /** The short name under a column pair. */
  axisLabel?: (key: string) => string
  /** The name in the tooltip and for screen readers. */
  title?: (key: string) => string
  /** When names are thinned out, count from the first or the last column. */
  labelFrom?: 'start' | 'end'
  /** The least room, in pixels, between two names under the axis. */
  labelGap?: number
  plotHeight?: number
  extraRows?: (index: number) => { label: string; value: string }[]
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const values = data.map((d) => ({ key: d.key, in: Number(d.in), out: Number(d.out) }))
  const ticks = axisTicks(Math.max(0, ...values.flatMap((v) => [v.in, v.out])))
  const domain = ticks.at(-1) ?? 1
  const base = plotTop + plotHeight
  const y = (v: number) => base - (v / domain) * plotHeight
  const plotWidth = Math.max(0, width - axisWidth)
  const band = values.length ? plotWidth / values.length : 0
  const barWidth = Math.max(2, Math.min(16, (band * 0.7 - 2) / 2))
  const visible = (v: number) => (v > 0 ? Math.min(y(v), base - 1.5) : base)
  const current = active === null ? null : values[active]
  const left = (i: number) => axisWidth + band * i
  // On a narrow chart only every n-th column is named; the active one always is.
  const labelEvery = band > 0 ? Math.max(1, Math.ceil(labelGap / band)) : 1
  const named = (i: number) =>
    active === i || (labelFrom === 'end' ? values.length - 1 - i : i) % labelEvery === 0

  return (
    <div
      ref={ref}
      className="relative"
      style={{ height: plotTop + plotHeight + axisBand }}
      onPointerLeave={() => setActive(null)}
    >
      {width > 0 ? (
        <svg
          width={width}
          height={plotTop + plotHeight + axisBand}
          aria-hidden="true"
          className="block overflow-visible"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={axisWidth}
                x2={width}
                y1={y(t)}
                y2={y(t)}
                stroke={t === 0 ? 'var(--color-border)' : 'var(--color-divider)'}
                shapeRendering="crispEdges"
              />
              <text
                x={axisWidth - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-faint text-[11px] tabular-nums"
              >
                {t === 0 ? '0' : compactRupiah(t, { prefix: false })}
              </text>
            </g>
          ))}
          {values.map((v, i) => {
            const center = left(i) + band / 2
            return (
              <g key={v.key}>
                {active === i ? (
                  <rect
                    x={left(i) + 1}
                    y={plotTop}
                    width={Math.max(0, band - 2)}
                    height={plotHeight}
                    rx={4}
                    fill="var(--color-hover)"
                  />
                ) : null}
                <path
                  d={columnPath(center - barWidth - 1, visible(v.in), barWidth, base)}
                  fill={chartColor.in}
                />
                <path
                  d={columnPath(center + 1, visible(v.out), barWidth, base)}
                  fill={chartColor.out}
                />
                <text
                  x={center}
                  y={base + 16}
                  textAnchor="middle"
                  className={cn('text-[11px]', active === i ? 'fill-foreground' : 'fill-faint')}
                >
                  {named(i) ? axisLabel(v.key) : ''}
                </text>
              </g>
            )
          })}
        </svg>
      ) : null}
      {/* The whole column pair, axis label included, is the hover and focus target. */}
      {width > 0
        ? values.map((v, i) => (
            <button
              key={v.key}
              type="button"
              aria-label={`${title(v.key)}: masuk ${formatRupiah(v.in)}, keluar ${formatRupiah(v.out)}`}
              className="absolute cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              style={{ left: left(i), top: plotTop, width: band, height: plotHeight + axisBand }}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            />
          ))
        : null}
      {current && active !== null ? (
        <ChartTooltip
          title={title(current.key)}
          side={left(active) + band / 2 < width / 2 ? 'right' : 'left'}
          anchor={
            left(active) + band / 2 < width / 2 ? left(active) + band + 6 : width - left(active) + 6
          }
          rows={[
            { color: chartColor.in, value: formatRupiah(current.in), label: 'Masuk' },
            { color: chartColor.out, value: formatRupiah(current.out), label: 'Keluar' },
            { value: formatRupiah(current.in - current.out), label: 'Selisih' },
            ...(extraRows?.(active) ?? []),
          ]}
        />
      ) : null}
    </div>
  )
}

function ChartTooltip({
  title,
  rows,
  side,
  anchor,
}: {
  title: string
  rows: { color?: string; value: string; label: string }[]
  side: 'left' | 'right'
  anchor: number
}) {
  return (
    <div
      className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-lg border border-border bg-card px-3 py-2.5 text-[13px] shadow-card"
      style={side === 'right' ? { left: anchor } : { right: anchor }}
    >
      <div className="mb-1.5 text-xs text-muted-foreground">{title}</div>
      <ul className="grid gap-1">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-0.5 w-3 flex-none rounded-full"
              style={{ background: r.color ?? 'transparent' }}
            />
            <span className="font-semibold tabular-nums">{r.value}</span>
            <span className="text-muted-foreground">{r.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Parts of one whole as a thin bar: each part a block, a 2px gap between them,
 * no text on the bar (the list beside it carries the figures).
 */
export function SegmentedBar({
  parts,
  label,
}: {
  parts: { key: string; label: string; value: number; color: string }[]
  label: string
}) {
  const total = parts.reduce((sum, p) => sum + p.value, 0)
  const shown = parts.filter((p) => p.value > 0)
  return (
    <div
      role="img"
      aria-label={`${label}: ${shown
        .map((p) => `${p.label} ${formatPercent((p.value / total) * 100)}`)
        .join(', ')}`}
      className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-divider"
    >
      {total > 0
        ? shown.map((p) => (
            <span
              key={p.key}
              title={`${p.label}: ${formatPercent((p.value / total) * 100)}`}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{ width: `${(p.value / total) * 100}%`, background: p.color }}
            />
          ))
        : null}
    </div>
  )
}

/**
 * A ratio against a whole: the fill on a lighter track of the same hue. Hidden
 * from screen readers: the percentage is always written beside it.
 */
export function Meter({
  value,
  label,
  color = chartColor.in,
  track = chartColor.track,
  className,
}: {
  value: number
  label: string
  color?: string
  track?: string
  className?: string
}) {
  const clamped = Math.max(0, Math.min(100, value))
  return (
    <div
      aria-hidden="true"
      title={label}
      className={cn('h-2 w-full overflow-hidden rounded-full', className)}
      style={{ background: track }}
    >
      <div
        className="h-full rounded-full"
        style={{ width: `${clamped}%`, background: color, minWidth: clamped > 0 ? 4 : 0 }}
      />
    </div>
  )
}

/** Ranked bars, largest first, one hue: a name and an amount over each bar. */
export function RankedBars({
  rows,
  color,
  total,
}: {
  /** `label` replaces the plain name, e.g. with a link; `key` defaults to the name. */
  rows: { key?: string; name: string; label?: ReactNode; amount: number }[]
  color: string
  total: number
}) {
  const max = Math.max(0, ...rows.map((r) => r.amount))
  return (
    <ul className="grid gap-3.5">
      {rows.map((r) => (
        <li key={r.key ?? r.name}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate" title={r.name}>
              {r.label ?? r.name}
            </span>
            <span className="flex-none font-medium tabular-nums">
              {compactRupiah(r.amount)}
              <span className="ml-1.5 font-normal text-faint">
                {total > 0 ? formatPercent((r.amount / total) * 100) : ''}
              </span>
            </span>
          </div>
          <div className="h-2 w-full">
            <div
              className="h-full rounded-r-full"
              style={{
                width: `${max > 0 ? (r.amount / max) * 100 : 0}%`,
                minWidth: r.amount > 0 ? 4 : 0,
                background: color,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
