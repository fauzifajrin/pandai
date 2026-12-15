import { type JobKind, jobKindLabel, jobKinds } from '@fabrikasi/core/costing'
import { formatQty, formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FileSpreadsheet, Plus } from 'lucide-react'
import { EstimateTabs } from '@/components/estimate-tabs'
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
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { type EstimateList, estimatesQuery } from '@/lib/estimates'
import { downloadXlsx } from '@/lib/excel'
import { requireCan, useCan } from '@/lib/me'
import { formatTimestampDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const statuses = [
  { value: 'draft', label: 'Belum jadi penawaran' },
  { value: 'penawaran', label: 'Sudah jadi penawaran' },
] as const
type Status = (typeof statuses)[number]['value']

const sorts = [
  { value: 'terbaru', label: 'Terakhir diubah' },
  { value: 'terlama', label: 'Paling lama diubah' },
  { value: 'harga', label: 'Harga jual terbesar' },
  { value: 'margin-tinggi', label: 'Margin tertinggi' },
  { value: 'margin-rendah', label: 'Margin terendah' },
] as const
type Sort = (typeof sorts)[number]['value']

/** The list carries customer names, not ids, so the filter keeps the name. */
const searchName = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : undefined

type Search = ListSearch & { jenis?: JobKind; status?: Status; customer?: string }

export const Route = createFileRoute('/_app/estimasi/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...listSearch(search),
    jenis: searchOneOf(search.jenis, jobKinds),
    status: searchOneOf(
      search.status,
      statuses.map((s) => s.value),
    ),
    customer: searchName(search.customer),
  }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'costing.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(estimatesQuery()),
  component: EstimatesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 text-muted-foreground first:pl-5 last:pr-5'

type Row = EstimateList[number]

/** Margin as a share of the selling price, "16,7%". */
function marginOf(r: Row) {
  const price = Number(r.sellingPrice)
  if (price <= 0) return null
  const margin = sumDecimals([r.sellingPrice, `-${r.hpp}`])
  return { margin, percent: (Number(margin) / price) * 100 }
}

const percent = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })

function EstimatesPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { data } = useSuspenseQuery(estimatesQuery())
  const can = useCan()
  const canEdit = can('costing.edit')
  const range = dateRange(search)
  const filtered = Boolean(search.q || search.jenis || search.status || search.customer || range)
  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'terbaru'
  const rows = sortRows(
    data.filter(
      (r) =>
        matchesText(search.q, r.number, r.name, r.customerName) &&
        (!search.jenis || r.kind === search.jenis) &&
        (!search.status || (search.status === 'penawaran') === r.quotes > 0) &&
        (!search.customer || r.customerName === search.customer) &&
        inDates(r.updatedAt, range),
    ),
    sort,
  )
  const kinds = optionsFrom(data, (r) => ({ value: r.kind, label: jobKindLabel[r.kind] }))
  const customers = optionsFrom(data, (r) => ({ value: r.customerName, label: r.customerName }))

  return (
    <>
      <PageHeader
        title="Estimasi HPP"
        description="Hitung biaya material, upah, dan overhead sebelum kasih harga ke customer."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportRows(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {canEdit ? (
              <Link to="/estimasi/baru" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden="true" />
                Buat estimasi
              </Link>
            ) : null}
          </>
        }
      />
      <EstimateTabs />
      <FilterBar>
        <SearchBox
          label="Cari estimasi"
          placeholder="Cari nomor, pekerjaan, customer"
          value={search.q}
          onChange={(q) => setSearch({ q })}
        />
        {kinds.length || search.jenis ? (
          <FilterSelect
            label="Jenis pekerjaan"
            allLabel="Semua jenis"
            options={kinds}
            value={search.jenis}
            onChange={(jenis) => setSearch({ jenis: searchOneOf(jenis, jobKinds) })}
          />
        ) : null}
        {customers.length || search.customer ? (
          <FilterSelect
            label="Customer"
            allLabel="Semua customer"
            options={customers}
            selectedLabel={search.customer}
            value={search.customer}
            onChange={(customer) => setSearch({ customer })}
          />
        ) : null}
        <FilterSelect
          label="Status"
          allLabel="Semua status"
          options={[...statuses]}
          value={search.status}
          onChange={(status) =>
            setSearch({
              status: searchOneOf(
                status,
                statuses.map((s) => s.value),
              ),
            })
          }
        />
        <PeriodFilter label="Terakhir diubah" value={search} onChange={setSearch} />
        <FilterSelect
          label="Urutkan"
          options={[...sorts]}
          value={sort}
          onChange={(urut) => setSearch({ urut })}
        />
      </FilterBar>
      <FilterSummary
        shown={rows.length}
        total={data.length}
        noun="estimasi"
        active={filtered}
        onReset={() => navigate({ search: { urut: search.urut }, replace: true })}
      >
        {rows.length ? (
          <span>
            Harga jual{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(sumDecimals(rows.map((r) => r.sellingPrice)))}
            </span>{' '}
            · HPP{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(sumDecimals(rows.map((r) => r.hpp)))}
            </span>
          </span>
        ) : null}
      </FilterSummary>

      {rows.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {filtered
            ? 'Tidak ada estimasi yang cocok dengan filter.'
            : canEdit
              ? 'Belum ada estimasi. Mulai dari template kanopi, railing, konstruksi baja, atau grating.'
              : 'Belum ada estimasi.'}
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-divider overflow-hidden sm:hidden">
            {rows.map((r) => {
              const m = marginOf(r)
              return (
                <Link
                  key={r.id}
                  to="/estimasi/$id"
                  params={{ id: r.id }}
                  className="block px-4 py-3 hover:bg-subtle"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="truncate text-sm font-medium">{r.name}</span>
                    <span className="text-sm font-semibold tabular-nums">
                      {formatRupiah(r.sellingPrice)}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
                    {r.number} · {jobKindLabel[r.kind]}
                    {r.customerName ? ` · ${r.customerName}` : ''}
                  </div>
                  <div className="mt-1 text-xs text-faint">
                    HPP {formatRupiah(r.hpp)}
                    {m ? ` · margin ${percent.format(m.percent)}%` : ''}
                    {r.quotes ? ` · ${r.quotes} penawaran` : ''}
                  </div>
                </Link>
              )
            })}
          </Card>

          <Card className="hidden overflow-hidden sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      Estimasi
                    </th>
                    <th scope="col" className={th}>
                      Customer
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Berat
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      HPP
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Harga jual
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Margin
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const m = marginOf(r)
                    return (
                      <tr key={r.id} className="relative hover:bg-subtle">
                        <td className={td}>
                          <Link
                            to="/estimasi/$id"
                            params={{ id: r.id }}
                            className="after:absolute after:inset-0 font-medium text-foreground hover:text-accent-foreground"
                          >
                            {r.name}
                          </Link>
                          <div className="text-xs text-faint tabular-nums">
                            {r.number} · {jobKindLabel[r.kind]} · v{r.version} ·{' '}
                            {formatTimestampDate(r.updatedAt)}
                          </div>
                        </td>
                        <td className={cn(td, 'max-w-[220px] truncate')}>
                          {r.customerName ?? '—'}
                        </td>
                        <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                          {Number(r.totalWeight) > 0 ? `${formatQty(r.totalWeight)} kg` : '—'}
                        </td>
                        <td className={cn(td, 'text-right tabular-nums')}>{formatRupiah(r.hpp)}</td>
                        <td
                          className={cn(td, 'text-right font-medium text-foreground tabular-nums')}
                        >
                          {formatRupiah(r.sellingPrice)}
                        </td>
                        <td
                          className={cn(
                            td,
                            'text-right tabular-nums',
                            m && m.percent < 0 ? 'text-err' : '',
                          )}
                        >
                          {m ? `${percent.format(m.percent)}%` : '—'}
                        </td>
                        <td className={td}>
                          {r.quotes ? (
                            <Badge tone="ok">
                              {r.quotes > 1 ? `${r.quotes} penawaran` : 'Jadi penawaran'}
                            </Badge>
                          ) : (
                            <Badge>Draft</Badge>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  )
}

/** Rows without a price (no margin) always go last. */
function byMargin(a: Row, b: Row, direction: 1 | -1) {
  const [ma, mb] = [marginOf(a)?.percent, marginOf(b)?.percent]
  if (ma === undefined || mb === undefined)
    return (ma === undefined ? 1 : 0) - (mb === undefined ? 1 : 0)
  return (ma - mb) * direction
}

function sortRows(rows: Row[], sort: Sort) {
  const by: Record<Sort, (a: Row, b: Row) => number> = {
    terbaru: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    terlama: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
    harga: (a, b) => Number(b.sellingPrice) - Number(a.sellingPrice),
    'margin-tinggi': (a, b) => byMargin(a, b, -1),
    'margin-rendah': (a, b) => byMargin(a, b, 1),
  }
  return [...rows].sort(by[sort])
}

function exportRows(rows: Row[]) {
  return downloadXlsx(
    'Estimasi HPP.xlsx',
    [
      { header: 'Nomor', width: 14 },
      { header: 'Pekerjaan', width: 34 },
      { header: 'Jenis', width: 16 },
      { header: 'Customer', width: 28 },
      { header: 'Versi', width: 8, format: '0' },
      { header: 'Berat (kg)', width: 12, format: '#,##0.0' },
      { header: 'HPP', width: 16 },
      { header: 'Harga jual', width: 16 },
      { header: 'Margin', width: 16 },
      { header: 'Margin %', width: 10, format: '0.0' },
      { header: 'Penawaran', width: 10, format: '0' },
    ],
    rows.map((r) => {
      const m = marginOf(r)
      return [
        r.number,
        r.name,
        jobKindLabel[r.kind],
        r.customerName,
        r.version,
        Number(r.totalWeight),
        Number(r.hpp),
        Number(r.sellingPrice),
        m ? Number(m.margin) : null,
        m ? Math.round(m.percent * 10) / 10 : null,
        r.quotes,
      ]
    }),
  )
}
