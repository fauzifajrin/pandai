import { todayIn } from '@fabrikasi/core/numbering'
import {
  isIsoDate,
  type Period,
  type PeriodKind,
  parsePeriod,
  periodOf,
  shiftPeriod,
} from '@fabrikasi/core/periods'
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'

/*
 * Filters for list pages. They live in the URL, so they survive opening a row
 * and coming back, and a filtered list can be shared as a link.
 */

/** The filters most lists share: free text, a date period and an order. */
export type ListSearch = {
  q?: string
  /** A month ("2026-02"), quarter ("2026-Q1") or year ("2026"). */
  periode?: string
  /** A date range when no period is picked. */
  dari?: string
  sampai?: string
  urut?: string
}

const token = /^[\w-]{1,80}$/

/** An id or option value from the URL, or nothing. */
export const searchToken = (value: unknown) =>
  typeof value === 'string' && token.test(value) ? value : undefined

/** One of a fixed set of values from the URL, or nothing. */
export const searchOneOf = <T extends string>(value: unknown, options: readonly T[]) =>
  options.includes(value as T) ? (value as T) : undefined

/**
 * A period key from the URL, or nothing. A year typed by hand ("?periode=2026")
 * reaches us as a number.
 */
export function searchPeriod(value: unknown) {
  const key = typeof value === 'number' ? String(value) : value
  return parsePeriod(key) ? (key as string) : undefined
}

export function listSearch(search: Record<string, unknown>): ListSearch {
  const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 100) : undefined
  const periode = searchPeriod(search.periode)
  return {
    q,
    periode,
    dari: !periode && isIsoDate(search.dari) ? search.dari : undefined,
    sampai: !periode && isIsoDate(search.sampai) ? search.sampai : undefined,
    urut: searchToken(search.urut),
  }
}

/** The dates a list is narrowed to, or null for all time. */
export function dateRange(search: Pick<ListSearch, 'periode' | 'dari' | 'sampai'>) {
  const period = parsePeriod(search.periode)
  if (period) return { from: period.from, to: period.to }
  if (search.dari || search.sampai) return { from: search.dari ?? null, to: search.sampai ?? null }
  return null
}

/** Whether a date (or timestamp, read in Jakarta time) falls in the picked dates. */
export function inDates(
  value: string | Date | null | undefined,
  range: ReturnType<typeof dateRange>,
) {
  if (!range) return true
  if (!value) return false
  const day =
    typeof value === 'string' && value.length === 10
      ? value
      : todayIn('Asia/Jakarta', new Date(value))
  return (!range.from || day >= range.from) && (!range.to || day <= range.to)
}

/** Free-text match over several fields, ignoring case. */
export function matchesText(needle: string | undefined, ...values: (string | null | undefined)[]) {
  const q = needle?.trim().toLowerCase()
  if (!q) return true
  return values.some((v) => v?.toLowerCase().includes(q))
}

/** Distinct options from the rows, sorted by name, for a picker. */
export function optionsFrom<T>(
  rows: T[],
  pick: (row: T) => { value: string | null | undefined; label: string | null | undefined },
) {
  const seen = new Map<string, string>()
  for (const row of rows) {
    const { value, label } = pick(row)
    if (value && !seen.has(value)) seen.set(value, label || value)
  }
  return [...seen]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'id'))
}

const months = [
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
const shortMonths = months.map((m) => m.slice(0, 3))

/** "Februari 2026", "Q1 2026 (Jan–Mar)", "Tahun 2026". */
export function periodName(period: Period) {
  const y = period.from.slice(0, 4)
  const m = Number(period.from.slice(5, 7)) - 1
  if (period.kind === 'month') return `${months[m]} ${y}`
  if (period.kind === 'quarter')
    return `Q${Math.ceil((m + 1) / 3)} ${y} (${shortMonths[m]}–${shortMonths[m + 2]})`
  return `Tahun ${y}`
}

const shortDay = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const dayName = (date: string) => shortDay.format(new Date(`${date}T00:00:00Z`))

/** The picked dates in words, for a heading or an empty state. */
export function datesName(search: Pick<ListSearch, 'periode' | 'dari' | 'sampai'>) {
  const period = parsePeriod(search.periode)
  if (period) return periodName(period)
  if (search.dari && search.sampai) return `${dayName(search.dari)} – ${dayName(search.sampai)}`
  if (search.dari) return `sejak ${dayName(search.dari)}`
  if (search.sampai) return `sampai ${dayName(search.sampai)}`
  return 'Semua waktu'
}

export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mb-3 flex flex-wrap items-center gap-2', className)}>{children}</div>
}

/** A search box that writes to the URL a moment after typing stops. */
export function SearchBox({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string | undefined
  onChange: (value: string | undefined) => void
  placeholder: string
  label: string
  className?: string
}) {
  const [text, setText] = useState(value ?? '')
  // What the box last wrote; anything else in the URL (a reset, going back) replaces the text.
  const written = useRef(value ?? '')
  useEffect(() => {
    if ((value ?? '') === written.current) return
    written.current = value ?? ''
    setText(value ?? '')
  }, [value])
  useEffect(() => {
    const next = text.trim() ? text : ''
    if (next === written.current) return
    const timer = setTimeout(() => {
      written.current = next
      onChange(next || undefined)
    }, 250)
    return () => clearTimeout(timer)
  }, [text, onChange])
  return (
    <div className={cn('relative w-full sm:w-64', className)}>
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
        aria-hidden="true"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        className="pl-9"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </div>
  )
}

/** A picker for one filter; the empty choice ("Semua …") clears it. */
// Names of options seen this session, so a pick stays named after a tab change
// leaves it with no rows (and so out of the options built from them).
const seenLabels = new Map<string, string>()

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
  selectedLabel,
  className,
}: {
  label: string
  value: string | undefined
  onChange: (value: string | undefined) => void
  options: { value: string; label: string }[]
  /** Without it there is no empty choice, as for an order. */
  allLabel?: string
  /** The pick's name when no row on screen carries it, e.g. from a master list. */
  selectedLabel?: string
  className?: string
}) {
  for (const o of options) seenLabels.set(`${label}\u0000${o.value}`, o.label)
  const active = Boolean(allLabel && value)
  // A pick with no rows here is still the filter in force: show it, never "all".
  const stale = active && value && !options.some((o) => o.value === value)
  const shown = stale
    ? [
        {
          value: value as string,
          label: selectedLabel ?? seenLabels.get(`${label}\u0000${value}`) ?? `${label} terpilih`,
        },
        ...options,
      ]
    : options
  const select = (
    <Select
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || undefined)}
      className={cn(
        'w-auto max-w-full min-w-36 flex-1 truncate sm:max-w-56 sm:flex-none',
        active && 'border-primary/60 bg-accent/40 font-medium',
        className,
      )}
    >
      {allLabel ? <option value="">{allLabel}</option> : null}
      {shown.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  )
  if (!stale) return select
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 sm:flex-none">
      {select}
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Hapus filter ${label.toLowerCase()}`}
        title="Hapus filter"
        onClick={() => onChange(undefined)}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

type DatesValue = Pick<ListSearch, 'periode' | 'dari' | 'sampai'>
type DatesMode = 'all' | PeriodKind | 'range'

const modeLabel: Record<DatesMode, string> = {
  all: 'Semua waktu',
  month: 'Per bulan',
  quarter: 'Per kuartal',
  year: 'Per tahun',
  range: 'Rentang tanggal',
}

/**
 * Narrows a list to a month, a quarter, a year or a date range, stepping
 * back and forth with the arrows. `allowAll` and `allowRange` drop choices a
 * page can't serve.
 */
export function PeriodFilter({
  value,
  onChange,
  allowAll = true,
  allowRange = true,
  label = 'Periode',
}: {
  value: DatesValue
  onChange: (next: DatesValue) => void
  allowAll?: boolean
  allowRange?: boolean
  label?: string
}) {
  const today = todayIn()
  const period = parsePeriod(value.periode)
  const mode: DatesMode = period
    ? period.kind
    : value.dari || value.sampai
      ? 'range'
      : allowAll
        ? 'all'
        : 'month'
  const modes = (['all', 'month', 'quarter', 'year', 'range'] as const).filter(
    (m) => (m !== 'all' || allowAll) && (m !== 'range' || allowRange),
  )
  // Switching kind keeps to the time already in view: Q1 2025 becomes March 2025.
  // ISO dates sort as text, so the earlier of two is the first after sorting.
  const anchor = [period?.to ?? value.sampai ?? today, today].sort()[0] ?? today
  const pick = (next: DatesMode) => {
    if (next === 'all') onChange({ periode: undefined, dari: undefined, sampai: undefined })
    else if (next === 'range')
      onChange({
        periode: undefined,
        dari: period?.from ?? `${today.slice(0, 7)}-01`,
        sampai: period ? anchor : today,
      })
    else onChange({ periode: periodOf(next, anchor).key, dari: undefined, sampai: undefined })
  }
  const shown = period ?? (mode === 'month' ? periodOf('month', today) : null)

  return (
    <fieldset className="flex max-w-full min-w-0 flex-wrap items-center gap-1">
      <legend className="sr-only">{label}</legend>
      <Select
        aria-label={`${label}: jenis`}
        value={mode}
        onChange={(e) => pick(e.target.value as DatesMode)}
        className={cn(
          'w-auto min-w-0',
          mode !== 'all' && allowAll && 'border-primary/60 bg-accent/40 font-medium',
        )}
      >
        {modes.map((m) => (
          <option key={m} value={m}>
            {modeLabel[m]}
          </option>
        ))}
      </Select>
      {shown ? (
        <span className="inline-flex items-center">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${label} sebelumnya`}
            onClick={() => onChange({ periode: shiftPeriod(shown, -1).key })}
          >
            <ChevronLeft />
          </Button>
          <span
            aria-live="polite"
            className="min-w-24 px-1 text-center text-sm font-medium whitespace-nowrap"
          >
            {periodName(shown)}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${label} berikutnya`}
            onClick={() => onChange({ periode: shiftPeriod(shown, 1).key })}
          >
            <ChevronRight />
          </Button>
        </span>
      ) : null}
      {mode === 'range' ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <Input
            type="date"
            aria-label="Dari tanggal"
            value={value.dari ?? ''}
            max={value.sampai}
            onChange={(e) => onChange({ periode: undefined, dari: e.target.value || undefined })}
            className="w-auto"
          />
          –
          <Input
            type="date"
            aria-label="Sampai tanggal"
            value={value.sampai ?? ''}
            min={value.dari}
            onChange={(e) => onChange({ periode: undefined, sampai: e.target.value || undefined })}
            className="w-auto"
          />
        </span>
      ) : null}
    </fieldset>
  )
}

/** "12 dari 48 invoice", an optional total, and a way out of the filters. */
export function FilterSummary({
  shown,
  total,
  noun,
  active,
  onReset,
  children,
}: {
  shown: number
  total: number
  noun: string
  active: boolean
  onReset: () => void
  children?: ReactNode
}) {
  return (
    <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
      <span aria-live="polite">
        {active ? (
          <>
            <span className="font-medium text-foreground tabular-nums">{shown}</span> dari{' '}
            <span className="tabular-nums">{total}</span> {noun}
          </>
        ) : (
          <>
            <span className="font-medium text-foreground tabular-nums">{total}</span> {noun}
          </>
        )}
      </span>
      {children}
      {active ? (
        <Button variant="ghost" size="sm" onClick={onReset} className="-ml-1 text-muted-foreground">
          <X aria-hidden="true" />
          Hapus filter
        </Button>
      ) : null}
    </div>
  )
}
