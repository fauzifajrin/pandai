import { formatQty, formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { type PurchaseStatus, purchaseStatuses } from '@fabrikasi/core/schemas'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import {
  dateRange,
  FilterBar,
  FilterSelect,
  FilterSummary,
  inDates,
  type ListSearch,
  listSearch,
  matchesText,
  optionsFrom,
  PeriodFilter,
  SearchBox,
  searchOneOf,
  searchToken,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { requireCan, useCan } from '@/lib/me'
import {
  type PurchaseRow,
  type PurchaseView,
  purchaseStatusMeta,
  purchasesQuery,
} from '@/lib/purchases'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const views: { value: PurchaseView; label: string }[] = [
  { value: 'open', label: 'Berjalan' },
  { value: 'payable', label: 'Belum lunas' },
  { value: 'all', label: 'Semua' },
]

const sorts = [
  { value: 'terbaru', label: 'Terbaru' },
  { value: 'terlama', label: 'Terlama' },
  { value: 'kirim', label: 'Jadwal kirim terdekat' },
  { value: 'sisa', label: 'Sisa bayar terbesar' },
  { value: 'nilai', label: 'Nilai terbesar' },
] as const
type Sort = (typeof sorts)[number]['value']

type Search = ListSearch & {
  view?: PurchaseView
  vendor?: string
  proyek?: string
  status?: PurchaseStatus
}

export const Route = createFileRoute('/_app/pembelian/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    view: views.some((v) => v.value === search.view) ? (search.view as PurchaseView) : undefined,
    ...listSearch(search),
    vendor: searchToken(search.vendor),
    proyek: searchToken(search.proyek),
    status: searchOneOf(search.status, purchaseStatuses),
  }),
  loaderDeps: ({ search }) => ({ view: search.view ?? 'open' }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'purchases.view'),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(purchasesQuery(deps.view)),
  component: PurchasesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function PurchasesPage() {
  const search = Route.useSearch()
  const { view = 'open' } = search
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { data } = useSuspenseQuery(purchasesQuery(view))
  const can = useCan()
  const range = dateRange(search)
  const filtered = Boolean(search.q || search.vendor || search.proyek || search.status || range)
  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'terbaru'
  const rows = sortRows(
    data.rows.filter(
      (r) =>
        matchesText(search.q, r.number, r.vendorName, r.project?.number, r.project?.name) &&
        (!search.vendor || r.vendorId === search.vendor) &&
        (!search.proyek || r.project?.id === search.proyek) &&
        (!search.status || r.status === search.status) &&
        inDates(r.issueDate, range),
    ),
    sort,
  )
  const vendors = optionsFrom(data.rows, (r) => ({ value: r.vendorId, label: r.vendorName }))
  const projects = optionsFrom(data.rows, (r) => ({
    value: r.project?.id,
    label: r.project ? `${r.project.number} · ${r.project.name}` : null,
  }))
  const statuses = purchaseStatuses
    .filter((st) => data.rows.some((r) => r.status === st))
    .map((st) => ({ value: st, label: purchaseStatusMeta[st].label }))

  return (
    <>
      <PageHeader
        title="Pembelian"
        description="PO ke vendor material: harga per batang atau per kg, catat barang datang, lalu bayar dari kas."
        actions={
          can('purchases.edit') ? (
            <Link to="/pembelian/baru" className={buttonVariants({ variant: 'primary' })}>
              <Plus aria-hidden="true" />
              Buat PO
            </Link>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className="flex rounded-lg border border-input bg-card p-0.5" aria-label="Tampilan">
          {views.map((v) => (
            <Link
              key={v.value}
              to="/pembelian"
              search={(prev) => ({
                ...prev,
                view: v.value === 'open' ? undefined : v.value,
                status: undefined,
              })}
              aria-pressed={view === v.value}
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium text-muted-foreground no-underline hover:text-foreground',
                view === v.value && 'bg-accent text-accent-foreground',
              )}
            >
              {v.label}
            </Link>
          ))}
        </nav>
        <p className="text-sm text-muted-foreground sm:ml-auto">
          Hutang ke vendor{' '}
          <strong className="font-semibold text-foreground tabular-nums">
            {formatRupiah(data.payable)}
          </strong>
        </p>
      </div>
      <FilterBar>
        <SearchBox
          label="Cari PO"
          placeholder="Cari nomor, vendor, proyek"
          value={search.q}
          onChange={(q) => setSearch({ q })}
        />
        {vendors.length || search.vendor ? (
          <FilterSelect
            label="Vendor"
            allLabel="Semua vendor"
            options={vendors}
            value={search.vendor}
            onChange={(vendor) => setSearch({ vendor })}
          />
        ) : null}
        {projects.length || search.proyek ? (
          <FilterSelect
            label="Proyek"
            allLabel="Semua proyek"
            options={projects}
            value={search.proyek}
            onChange={(proyek) => setSearch({ proyek })}
          />
        ) : null}
        {statuses.length > 1 || search.status ? (
          <FilterSelect
            label="Status"
            allLabel="Semua status"
            options={statuses}
            value={search.status}
            onChange={(status) => setSearch({ status: status as PurchaseStatus | undefined })}
          />
        ) : null}
        <PeriodFilter label="Tanggal PO" value={search} onChange={setSearch} />
        <FilterSelect
          label="Urutkan"
          options={[...sorts]}
          value={sort}
          onChange={(urut) => setSearch({ urut })}
        />
      </FilterBar>
      <FilterSummary
        shown={rows.length}
        total={data.rows.length}
        noun="PO"
        active={filtered}
        onReset={() =>
          navigate({ search: { view: search.view, urut: search.urut }, replace: true })
        }
      >
        {rows.length ? (
          <span>
            Total{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(sumDecimals(rows.map((r) => r.total)))}
            </span>
            {rows.some((r) => leftToPay(r) > 0) ? (
              <>
                {' '}
                · sisa bayar{' '}
                <span className="font-medium text-foreground tabular-nums">
                  {formatRupiah(rows.reduce((sum, r) => sum + leftToPay(r), 0))}
                </span>
              </>
            ) : null}
          </span>
        ) : null}
      </FilterSummary>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead className="hidden sm:table-header-group">
              <tr>
                <th scope="col" className={th}>
                  PO
                </th>
                <th scope="col" className={th}>
                  Vendor
                </th>
                <th scope="col" className={th}>
                  Status
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Total
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Sisa bayar
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-muted-foreground">
                    {data.rows.length === 0
                      ? view === 'payable'
                        ? 'Tidak ada PO yang belum lunas.'
                        : 'Belum ada PO. Buat PO waktu pesan material ke vendor, supaya barang datang dan hutangnya tercatat.'
                      : filtered
                        ? 'Tidak ada PO yang cocok dengan filter.'
                        : 'Tidak ada PO yang cocok.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => <PurchaseTableRow key={row.id} row={row} />)
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

const isOwing = (row: PurchaseRow) => row.status !== 'draft' && row.status !== 'cancelled'
/** What is still to pay on an ordered PO; nothing on a draft or a cancelled one. */
const leftToPay = (row: PurchaseRow) =>
  isOwing(row) ? Math.max(Number(row.total) - Number(row.paid), 0) : 0

function sortRows(rows: PurchaseRow[], sort: Sort) {
  const by: Record<Sort, (a: PurchaseRow, b: PurchaseRow) => number> = {
    terbaru: (a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number),
    terlama: (a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number),
    // POs without a delivery date go last.
    kirim: (a, b) => (a.expectedDate ?? '9999').localeCompare(b.expectedDate ?? '9999'),
    sisa: (a, b) => leftToPay(b) - leftToPay(a),
    nilai: (a, b) => Number(b.total) - Number(a.total),
  }
  return [...rows].sort(by[sort])
}

function PurchaseTableRow({ row }: { row: PurchaseRow }) {
  const meta = purchaseStatusMeta[row.status]
  const owing = isOwing(row)
  const left = leftToPay(row)
  const partly = row.status === 'partial' || row.status === 'ordered'
  return (
    <tr className="relative hover:bg-subtle max-sm:grid max-sm:gap-1 max-sm:border-b max-sm:border-divider max-sm:px-5 max-sm:py-3 max-sm:[&>td]:border-0 max-sm:[&>td]:p-0">
      <td className={td}>
        <Link
          to="/pembelian/$id"
          params={{ id: row.id }}
          className="font-medium text-foreground tabular-nums no-underline after:absolute after:inset-0 hover:underline"
        >
          {row.number}
        </Link>
        <div className="text-[13px] text-faint">
          {formatDate(row.issueDate)}
          {row.expectedDate && partly ? ` · kirim ${formatDate(row.expectedDate)}` : ''}
        </div>
      </td>
      <td className={cn(td, 'max-w-72')}>
        <div className="truncate">{row.vendorName}</div>
        {row.project ? (
          <div className="truncate text-[13px] text-faint">
            {row.project.number} · {row.project.name}
          </div>
        ) : null}
      </td>
      <td className={td}>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {row.status === 'partial' ? (
          <div className="mt-1 text-[13px] text-faint tabular-nums">
            {formatQty(row.receivedQty)} dari {formatQty(row.orderedQty)} datang
          </div>
        ) : null}
      </td>
      <td className={cn(td, 'text-right tabular-nums whitespace-nowrap max-sm:text-left')}>
        {formatRupiah(row.total)}
      </td>
      <td className={cn(td, 'text-right tabular-nums whitespace-nowrap max-sm:text-left')}>
        {!owing ? (
          <span className="text-faint">—</span>
        ) : left > 0 ? (
          <span className="font-medium">{formatRupiah(String(left))}</span>
        ) : (
          <Badge tone="ok">Lunas</Badge>
        )}
      </td>
    </tr>
  )
}
