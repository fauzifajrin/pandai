import { projectCostTypeLabel } from '@fabrikasi/core/cashbook'
import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { parsePeriod } from '@fabrikasi/core/periods'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeftRight, ChartColumn, FileSpreadsheet, Paperclip, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { CashInsights, type CashSearch, CashStats, useStoredFlag } from '@/components/cash-summary'
import { CashTabs } from '@/components/cash-tabs'
import {
  FilterBar,
  FilterSelect,
  FilterSummary,
  matchesText,
  PeriodFilter,
  periodName,
  SearchBox,
  searchOneOf,
  searchPeriod,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import {
  type CashBook,
  cashAccountsQuery,
  cashBookQuery,
  cashCategoriesQuery,
  cashProjectsQuery,
  shortDate,
} from '@/lib/cash'
import { downloadXlsx } from '@/lib/excel'
import { useCan } from '@/lib/me'
import { cn } from '@/lib/utils'
import { vendorOptionsQuery } from '@/lib/vendors'

type Search = CashSearch
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = (value: unknown) => (typeof value === 'string' && uuid.test(value) ? value : undefined)

/**
 * What the server narrows the book by. Without a period: this month, or all
 * time for a project or vendor. Text and direction are filtered on the page.
 */
const bookQuery = (s: Search) => ({
  account: s.akun,
  period: s.periode ?? (s.proyek || s.vendor ? undefined : todayIn().slice(0, 7)),
  project: s.proyek,
  category: s.kategori,
  vendor: s.vendor,
})

export const Route = createFileRoute('/_app/kas/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    akun: id(search.akun),
    // `bulan` from older links is a month key too.
    periode: searchPeriod(search.periode) ?? searchPeriod(search.bulan),
    proyek: id(search.proyek),
    kategori: id(search.kategori),
    vendor: id(search.vendor),
    q: typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 100) : undefined,
    jenis: searchOneOf(search.jenis, ['in', 'out'] as const),
  }),
  loaderDeps: ({ search: { q: _q, jenis: _jenis, ...server } }) => server,
  loader: ({ context: { queryClient }, deps }) =>
    Promise.all([
      queryClient.ensureQueryData(cashAccountsQuery),
      queryClient.ensureQueryData(cashBookQuery(bookQuery(deps))),
    ]),
  component: CashPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

type Row = CashBook['rows'][number]

function CashPage() {
  const can = useCan()
  return can('cash.view') ? <Ledger /> : <MyCosts />
}

/** Text and direction, narrowed on the page over the rows the server sent. */
const shownRows = (rows: Row[], search: Search) =>
  rows.filter(
    (r) =>
      (!search.jenis || r.direction === search.jenis) &&
      matchesText(
        search.q,
        r.description,
        r.category?.name,
        r.project?.number,
        r.project?.name,
        r.vendor?.name,
        r.account.name,
        r.transferAccountName,
      ),
  )

const periodText = (book: CashBook) => {
  const period = parsePeriod(book.period?.key)
  return period ? periodName(period) : 'Semua waktu'
}

const activeSelect = 'border-primary/60 bg-accent/40 font-medium'

function Ledger() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const query = bookQuery(search)
  const { data: accounts } = useSuspenseQuery(cashAccountsQuery)
  const { data: book } = useSuspenseQuery(cashBookQuery(query))
  const { data: categories } = useQuery(cashCategoriesQuery)
  const { data: runningProjects } = useQuery(cashProjectsQuery)
  const can = useCan()
  const canEdit = can('cash.edit')
  const { data: vendorList } = useQuery({
    ...vendorOptionsQuery,
    enabled: can('vendors.view') || canEdit || can('cash.record'),
  })
  const active = accounts.filter((a) => !a.archived)
  // "Semua akun" is the open accounts, here, in the book and on the dashboard;
  // an archived one gets a chip only while it's being looked at.
  const totalBalance = sumDecimals(active.map((a) => a.balance ?? '0'))
  const single = search.akun ? accounts.find((a) => a.id === search.akun) : undefined
  const [insights, setInsights] = useStoredFlag('fabrikasi:kas-grafik', true)
  const hasFlow = book.rows.some((r) => !r.internal)
  const rows = shownRows(book.rows, search)
  const narrowed = Boolean(search.q || search.jenis)

  // Pickers list what exists, plus whatever the book itself mentions (a finished project, say).
  const projectOptions = new Map<string, string>()
  for (const p of runningProjects ?? []) projectOptions.set(p.id, `${p.number} · ${p.name}`)
  for (const r of book.rows) {
    if (r.project && !projectOptions.has(r.project.id))
      projectOptions.set(r.project.id, `${r.project.number} · ${r.project.name}`)
  }
  const vendorOptions = new Map<string, string>()
  for (const v of vendorList ?? []) vendorOptions.set(v.id, v.name)
  for (const r of book.rows) {
    if (r.vendor && !vendorOptions.has(r.vendor.id)) vendorOptions.set(r.vendor.id, r.vendor.name)
  }
  const toOptions = (map: Map<string, string>) =>
    [...map]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'))
  const visibleCategories = (categories ?? []).filter(
    (c) => !c.archived || c.id === search.kategori,
  )

  return (
    <>
      <PageHeader
        title="Kas & bank"
        description={`Saldo semua akun ${formatRupiah(totalBalance)}`}
        actions={
          canEdit ? (
            <>
              <Button variant="ghost" onClick={() => void exportBook(rows, single?.name)}>
                <FileSpreadsheet aria-hidden="true" />
                Export
              </Button>
              <Link to="/kas/impor" className={buttonVariants({ variant: 'ghost' })}>
                <FileSpreadsheet aria-hidden="true" />
                Impor Excel
              </Link>
              <Link to="/kas/transfer" className={buttonVariants()}>
                <ArrowLeftRight aria-hidden="true" />
                Transfer
              </Link>
              <Link
                to="/kas/baru"
                search={{ akun: search.akun }}
                className={buttonVariants({ variant: 'primary' })}
              >
                <Plus aria-hidden="true" />
                Catat transaksi
              </Link>
            </>
          ) : (
            <Button variant="ghost" onClick={() => void exportBook(rows, single?.name)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
          )
        }
      />
      <CashTabs />

      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        <AccountChip
          label="Semua akun"
          balance={totalBalance}
          selected={!search.akun}
          search={{ ...search, akun: undefined }}
        />
        {[...active, ...(single?.archived ? [single] : [])].map((a) => (
          <AccountChip
            key={a.id}
            label={a.name}
            hint={a.archived ? 'Diarsipkan' : a.kind === 'bank' ? (a.bankName ?? 'Bank') : 'Kas'}
            balance={a.balance}
            selected={search.akun === a.id}
            search={{ ...search, akun: a.id }}
          />
        ))}
      </div>

      {/* These narrow the whole book, figures and charts included. */}
      <FilterBar className="mb-4">
        <PeriodFilter
          value={{ periode: book.period?.key }}
          onChange={(next) => setSearch({ periode: next.periode })}
          allowAll={Boolean(search.proyek || search.vendor)}
          allowRange={false}
        />
        <Select
          aria-label="Kategori"
          value={search.kategori ?? ''}
          onChange={(e) => setSearch({ kategori: e.target.value || undefined })}
          className={cn(
            'w-auto max-w-full min-w-36 flex-1 truncate sm:max-w-56 sm:flex-none',
            search.kategori && activeSelect,
          )}
        >
          <option value="">Semua kategori</option>
          {(['out', 'in'] as const).map((direction) => (
            <optgroup key={direction} label={direction === 'out' ? 'Uang keluar' : 'Uang masuk'}>
              {visibleCategories
                .filter((c) => c.direction === direction)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
        {projectOptions.size ? (
          <FilterSelect
            label="Proyek"
            allLabel="Semua proyek"
            options={toOptions(projectOptions)}
            value={search.proyek}
            onChange={(proyek) => setSearch({ proyek })}
          />
        ) : null}
        {vendorOptions.size ? (
          <FilterSelect
            label="Vendor"
            allLabel="Semua vendor"
            options={toOptions(vendorOptions)}
            value={search.vendor}
            onChange={(vendor) => setSearch({ vendor })}
          />
        ) : null}
        {hasFlow ? (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            aria-pressed={insights}
            onClick={() => setInsights(!insights)}
          >
            <ChartColumn aria-hidden="true" />
            {insights ? 'Sembunyikan grafik' : 'Tampilkan grafik'}
          </Button>
        ) : null}
      </FilterBar>

      <CashStats book={book} single={Boolean(search.akun)} />
      {insights ? <CashInsights book={book} search={search} linkRows={canEdit} /> : null}

      {book.rows.length ? (
        <>
          {/* These only narrow the list below. */}
          <FilterBar>
            <SearchBox
              label="Cari transaksi"
              placeholder="Cari keterangan, kategori, proyek"
              value={search.q}
              onChange={(q) => setSearch({ q })}
            />
            <FilterSelect
              label="Jenis"
              allLabel="Masuk & keluar"
              options={[
                { value: 'in', label: 'Masuk' },
                { value: 'out', label: 'Keluar' },
              ]}
              value={search.jenis}
              onChange={(jenis) => setSearch({ jenis: searchOneOf(jenis, ['in', 'out'] as const) })}
            />
          </FilterBar>
          <FilterSummary
            shown={rows.length}
            total={book.rows.length}
            noun="transaksi"
            active={narrowed}
            onReset={() => setSearch({ q: undefined, jenis: undefined })}
          >
            {narrowed && rows.length ? <ShownTotals rows={rows} /> : null}
          </FilterSummary>
        </>
      ) : null}

      <Transactions
        rows={rows}
        showAccount={!search.akun}
        showBalance={book.rows.some((r) => r.balance !== null)}
        linkRows={canEdit}
        empty={
          narrowed
            ? 'Tidak ada transaksi yang cocok dengan filter.'
            : book.period
              ? `Belum ada transaksi di ${periodText(book)}.`
              : 'Belum ada transaksi.'
        }
      />
    </>
  )
}

/** Money in and out of the rows on screen. */
function ShownTotals({ rows }: { rows: Row[] }) {
  const total = (direction: Row['direction']) =>
    sumDecimals(rows.filter((r) => r.direction === direction).map((r) => r.amount))
  return (
    <span>
      Masuk <span className="font-medium text-ok tabular-nums">{formatRupiah(total('in'))}</span> ·
      keluar{' '}
      <span className="font-medium text-foreground tabular-nums">{formatRupiah(total('out'))}</span>
    </span>
  )
}

/** Field staff: the project costs they recorded. */
function MyCosts() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: book } = useSuspenseQuery(cashBookQuery(bookQuery(search)))
  const now = Date.now()
  return (
    <>
      <PageHeader
        title="Biaya proyek"
        description="Biaya yang kamu catat. Bisa diubah sampai 24 jam setelah dicatat."
        actions={
          <Link to="/kas/baru" className={buttonVariants({ variant: 'primary' })}>
            <Plus aria-hidden="true" />
            Catat biaya
          </Link>
        }
      />
      {book.period ? (
        <FilterBar className="mb-4">
          <PeriodFilter
            value={{ periode: book.period.key }}
            onChange={(next) =>
              navigate({ search: (prev) => ({ ...prev, periode: next.periode }), replace: true })
            }
            allowAll={false}
            allowRange={false}
          />
          <span className="ml-auto text-sm text-muted-foreground">
            Total{' '}
            <span className="font-semibold text-foreground tabular-nums">
              {formatRupiah(book.summary.totalOut)}
            </span>
          </span>
        </FilterBar>
      ) : null}
      <Transactions
        rows={book.rows}
        showAccount
        showBalance={false}
        linkRows={(r) => now - new Date(r.createdAt).getTime() < 24 * 3600_000}
        empty={`Belum ada biaya yang kamu catat di ${periodText(book)}.`}
      />
    </>
  )
}

function AccountChip({
  label,
  hint,
  balance,
  selected,
  search,
}: {
  label: string
  hint?: string
  balance: string | number | null
  selected: boolean
  search: Search
}) {
  return (
    <Link
      to="/kas"
      search={search}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'grid min-w-44 flex-none gap-0.5 rounded-xl border bg-card px-4 py-3 shadow-card hover:border-primary/40',
        selected ? 'border-primary ring-2 ring-primary/15' : 'border-chrome',
      )}
    >
      <span className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="truncate font-medium text-foreground">{label}</span>
        {hint ? <span className="text-xs text-faint">{hint}</span> : null}
      </span>
      <span className="text-[17px] font-semibold tracking-[-0.01em] tabular-nums">
        {balance === null ? '—' : formatRupiah(balance)}
      </span>
    </Link>
  )
}

function Meta({ row }: { row: Row }) {
  const parts: ReactNode[] = []
  if (row.transferId) {
    parts.push(
      row.direction === 'out'
        ? `Transfer ke ${row.transferAccountName ?? '—'}`
        : `Transfer dari ${row.transferAccountName ?? '—'}`,
    )
  } else if (row.category) parts.push(row.category.name)
  if (row.project) {
    parts.push(
      <Link
        key="project"
        to="/proyek/$id"
        params={{ id: row.project.id }}
        className="relative z-10 hover:text-foreground hover:underline"
      >
        {row.project.number}
        {row.costType && projectCostTypeLabel[row.costType] !== row.category?.name
          ? ` · ${projectCostTypeLabel[row.costType]}`
          : ''}
      </Link>,
    )
  }
  if (row.vendor) {
    parts.push(
      <Link
        key="vendor"
        to="/kas"
        search={{ vendor: row.vendor.id }}
        className="relative z-10 hover:text-foreground hover:underline"
      >
        ke {row.vendor.name}
      </Link>,
    )
  }
  if (row.source === 'import') parts.push('Impor')
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-faint">
      {parts.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed order of labels
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 ? <span aria-hidden="true">·</span> : null}
          {p}
        </span>
      ))}
      {row.receiptFileId ? <Paperclip className="size-3.5" aria-label="Ada foto nota" /> : null}
    </span>
  )
}

function Transactions({
  rows,
  showAccount,
  showBalance,
  linkRows,
  empty,
}: {
  rows: Row[]
  showAccount: boolean
  showBalance: boolean
  linkRows: boolean | ((row: Row) => boolean)
  empty: string
}) {
  if (rows.length === 0) {
    return <Card className="px-5 py-10 text-center text-sm text-muted-foreground">{empty}</Card>
  }
  const linked = (r: Row) => (typeof linkRows === 'function' ? linkRows(r) : linkRows)
  const amount = (r: Row) => (
    <span className={cn('tabular-nums', r.direction === 'in' ? 'text-ok' : 'text-foreground')}>
      {r.direction === 'in' ? '+' : '−'}
      {formatRupiah(r.amount)}
    </span>
  )
  const description = (r: Row) =>
    linked(r) ? (
      <Link
        to="/kas/$id"
        params={{ id: r.id }}
        className="font-medium text-foreground after:absolute after:inset-0 hover:text-accent-foreground"
      >
        {r.description}
      </Link>
    ) : (
      <span className="font-medium text-foreground">{r.description}</span>
    )

  return (
    <>
      <Card className="divide-y divide-divider overflow-hidden sm:hidden">
        {rows.map((r) => (
          <div key={r.id} className="relative grid gap-0.5 px-4 py-3 hover:bg-subtle">
            <div className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">{description(r)}</span>
              <span className="font-medium whitespace-nowrap">{amount(r)}</span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <Meta row={r} />
              <span className="text-xs whitespace-nowrap text-faint">
                {shortDate(r.date)}
                {showAccount ? ` · ${r.account.name}` : ''}
              </span>
            </div>
          </div>
        ))}
      </Card>

      <Card className="hidden overflow-hidden sm:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Tanggal
                </th>
                <th scope="col" className={th}>
                  Keterangan
                </th>
                {showAccount ? (
                  <th scope="col" className={th}>
                    Akun
                  </th>
                ) : null}
                <th scope="col" className={cn(th, 'text-right')}>
                  Masuk
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Keluar
                </th>
                {showBalance ? (
                  <th scope="col" className={cn(th, 'text-right')}>
                    Saldo
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="relative hover:bg-subtle">
                  <td className={cn(td, 'whitespace-nowrap text-muted-foreground tabular-nums')}>
                    {shortDate(r.date)}
                  </td>
                  <td className={cn(td, 'max-w-[420px]')}>
                    <div className="truncate">{description(r)}</div>
                    <Meta row={r} />
                  </td>
                  {showAccount ? (
                    <td className={cn(td, 'whitespace-nowrap text-muted-foreground')}>
                      {r.account.name}
                    </td>
                  ) : null}
                  <td className={cn(td, 'text-right whitespace-nowrap text-ok tabular-nums')}>
                    {r.direction === 'in' ? formatRupiah(r.amount) : ''}
                  </td>
                  <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                    {r.direction === 'out' ? formatRupiah(r.amount) : ''}
                  </td>
                  {showBalance ? (
                    <td
                      className={cn(
                        td,
                        'text-right whitespace-nowrap text-muted-foreground tabular-nums',
                      )}
                    >
                      {r.balance === null ? '' : formatRupiah(r.balance)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function exportBook(rows: Row[], accountName?: string) {
  const showBalance = rows.some((r) => r.balance !== null)
  return downloadXlsx(
    accountName ? `Kas ${accountName}.xlsx` : 'Kas & bank.xlsx',
    [
      { header: 'Tanggal', width: 12 },
      { header: 'Akun', width: 18 },
      { header: 'Keterangan', width: 36 },
      { header: 'Kategori', width: 20 },
      { header: 'Proyek', width: 14 },
      { header: 'Jenis biaya', width: 14 },
      { header: 'Vendor', width: 22 },
      { header: 'Masuk', width: 16 },
      { header: 'Keluar', width: 16 },
      ...(showBalance ? [{ header: 'Saldo', width: 16 }] : []),
      { header: 'Dicatat oleh', width: 18 },
    ],
    [...rows]
      .reverse()
      .map((r) => [
        new Date(`${r.date}T00:00:00Z`),
        r.account.name,
        r.description,
        r.transferId
          ? r.direction === 'out'
            ? `Transfer ke ${r.transferAccountName ?? ''}`
            : `Transfer dari ${r.transferAccountName ?? ''}`
          : (r.category?.name ?? null),
        r.project?.number ?? null,
        r.costType ? projectCostTypeLabel[r.costType] : null,
        r.vendor?.name ?? null,
        r.direction === 'in' ? Number(r.amount) : null,
        r.direction === 'out' ? Number(r.amount) : null,
        ...(showBalance ? [r.balance === null ? null : Number(r.balance)] : []),
        r.createdByName,
      ]),
  )
}
