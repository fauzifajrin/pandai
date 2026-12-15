import { formatQty, formatRupiah } from '@fabrikasi/core/money'
import type { StockItemCreateData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import {
  FilterBar,
  FilterSelect,
  FilterSummary,
  type ListSearch,
  listSearch,
  matchesText,
  optionsFrom,
  SearchBox,
  searchOneOf,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { emptyStockItem, StockItemForm } from '@/components/stock-item-form'
import { StockTabs } from '@/components/stock-tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { requireCan, useCan } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { type StockRow, stockItemQuery, stockQuery } from '@/lib/stock'
import { cn } from '@/lib/utils'

const sorts = [
  { value: 'nama', label: 'Nama A–Z' },
  { value: 'sedikit', label: 'Stok paling sedikit' },
  { value: 'nilai', label: 'Nilai terbesar' },
  { value: 'terakhir', label: 'Terakhir keluar/masuk' },
] as const
type Sort = (typeof sorts)[number]['value']

const levels = ['habis', 'ada'] as const
type Level = (typeof levels)[number]

type Search = Omit<ListSearch, 'periode' | 'dari' | 'sampai'> & {
  menipis?: boolean
  /** Out of stock, or still some left. */
  stok?: Level
  lokasi?: string
  nonaktif?: boolean
}

const flag = (value: unknown) => (value === true || value === 'true' ? true : undefined)
/** A free-text option from the URL, such as a location name. */
const searchLabel = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.slice(0, 80) : undefined

export const Route = createFileRoute('/_app/stok/')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const { q, urut } = listSearch(search)
    const menipis = flag(search.menipis)
    return {
      q,
      urut,
      menipis,
      stok: menipis ? undefined : searchOneOf(search.stok, levels),
      lokasi: searchLabel(search.lokasi),
      nonaktif: flag(search.nonaktif),
    }
  },
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'stock.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(stockQuery),
  component: StockPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function StockPage() {
  const search = Route.useSearch()
  const { menipis } = search
  const { data } = useSuspenseQuery(stockQuery)
  const can = useCan()
  const canEdit = can('stock.edit')
  const showValue = data.value !== null
  const navigate = useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ from: Route.fullPath, search: (prev) => ({ ...prev, ...patch }), replace: true })
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)

  const create = useMutation({
    mutationFn: async (json: StockItemCreateData) =>
      (await ok(client.api.stock.$post({ json }))).json(),
    onSuccess: async (item) => {
      queryClient.setQueryData(stockItemQuery(item.id).queryKey, item)
      await queryClient.invalidateQueries({ queryKey: ['stock', 'list'] })
      setAdding(false)
      await navigate({ to: '/stok/$id', params: { id: item.id } })
    },
  })

  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'nama'
  const level = menipis ? 'menipis' : search.stok
  const filtered = Boolean(search.q || level || search.lokasi)
  const visible = data.rows.filter((r) => search.nonaktif || r.active)
  const rows = sortRows(
    visible.filter(
      (r) =>
        matchesText(search.q, r.name, r.location) &&
        (!menipis || r.low) &&
        (search.stok !== 'habis' || Number(r.balance) <= 0) &&
        (search.stok !== 'ada' || Number(r.balance) > 0) &&
        (!search.lokasi || r.location === search.lokasi),
    ),
    sort,
  )
  const hiddenInactive = data.rows.filter((r) => !r.active).length
  const locations = optionsFrom(data.rows, (r) => ({ value: r.location, label: r.location }))
  const sortOptions = showValue ? [...sorts] : sorts.filter((s) => s.value !== 'nilai')

  return (
    <>
      <PageHeader
        title="Stok material"
        description="Material di gudang, yang diambil untuk proyek, dan sisa potongan yang masih bisa dipakai."
        actions={
          canEdit && !adding ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Tambah barang
            </Button>
          ) : null
        }
      />
      <StockTabs />

      {adding ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Barang stok baru</CardTitle>
          </CardHeader>
          <StockItemForm
            defaultValues={emptyStockItem}
            isNew
            submitLabel="Simpan barang"
            pending={create.isPending}
            error={create.error?.message}
            onSubmit={(json) => create.mutate(json)}
            onCancel={() => setAdding(false)}
          />
        </Card>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {data.low > 0 ? (
          <Link
            from={Route.fullPath}
            to="/stok"
            search={(prev) => ({ ...prev, menipis: menipis ? undefined : true, stok: undefined })}
            aria-pressed={!!menipis}
            className={cn(
              'rounded-full border px-3 py-1 text-[13px] font-medium no-underline',
              menipis
                ? 'border-warn bg-warn-bg text-warn'
                : 'border-input text-muted-foreground hover:text-foreground',
            )}
          >
            {data.low} hampir habis
          </Link>
        ) : null}
        {hiddenInactive > 0 ? (
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={Boolean(search.nonaktif)}
              onChange={(e) => setSearch({ nonaktif: e.target.checked || undefined })}
            />
            Tampilkan nonaktif ({hiddenInactive})
          </label>
        ) : null}
        {showValue ? (
          <p className="text-sm text-muted-foreground sm:ml-auto">
            Nilai stok{' '}
            <strong className="font-semibold text-foreground tabular-nums">
              {formatRupiah(data.value ?? '0')}
            </strong>
          </p>
        ) : null}
      </div>
      <FilterBar>
        <SearchBox
          label="Cari barang"
          placeholder="Cari nama atau lokasi"
          value={search.q}
          onChange={(q) => setSearch({ q })}
        />
        <FilterSelect
          label="Stok"
          allLabel="Semua stok"
          options={[
            { value: 'menipis', label: 'Hampir habis' },
            { value: 'habis', label: 'Habis' },
            { value: 'ada', label: 'Masih ada' },
          ]}
          value={level}
          onChange={(value) =>
            setSearch({
              menipis: value === 'menipis' ? true : undefined,
              stok: value === 'habis' || value === 'ada' ? value : undefined,
            })
          }
        />
        {locations.length || search.lokasi ? (
          <FilterSelect
            label="Lokasi"
            allLabel="Semua lokasi"
            options={locations}
            value={search.lokasi}
            onChange={(lokasi) => setSearch({ lokasi })}
          />
        ) : null}
        <FilterSelect
          label="Urutkan"
          options={sortOptions}
          value={sort}
          onChange={(urut) => setSearch({ urut })}
        />
      </FilterBar>
      <FilterSummary
        shown={rows.length}
        total={visible.length}
        noun="barang"
        active={filtered}
        onReset={() =>
          navigate({
            to: '/stok',
            search: { urut: search.urut, nonaktif: search.nonaktif },
            replace: true,
          })
        }
      >
        {showValue && rows.length ? (
          <span>
            Nilai{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(rows.reduce((sum, r) => sum + Number(r.value ?? 0), 0))}
            </span>
          </span>
        ) : null}
      </FilterSummary>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead className="hidden sm:table-header-group">
              <tr>
                <th scope="col" className={th}>
                  Barang
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Stok
                </th>
                {showValue ? (
                  <>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Harga rata-rata
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Nilai
                    </th>
                  </>
                ) : null}
                <th scope="col" className={th}>
                  Terakhir
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-muted-foreground">
                    {data.rows.length === 0
                      ? 'Belum ada barang di stok. Tambahkan material yang biasa disimpan di gudang, atau terima PO tanpa proyek ke stok.'
                      : filtered
                        ? 'Tidak ada barang yang cocok dengan filter.'
                        : 'Tidak ada barang yang cocok.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => <StockTableRow key={row.id} row={row} showValue={showValue} />)
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function sortRows(rows: StockRow[], sort: Sort) {
  const by: Record<Sort, (a: StockRow, b: StockRow) => number> = {
    nama: (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'id'),
    sedikit: (a, b) => Number(a.balance) - Number(b.balance),
    nilai: (a, b) => Number(b.value ?? 0) - Number(a.value ?? 0),
    // Never moved goes last.
    terakhir: (a, b) => (b.lastMovedOn ?? '').localeCompare(a.lastMovedOn ?? ''),
  }
  return [...rows].sort(by[sort])
}

function StockTableRow({ row, showValue }: { row: StockRow; showValue: boolean }) {
  const empty = Number(row.balance) <= 0
  return (
    <tr className="relative hover:bg-subtle max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-1 max-sm:border-b max-sm:border-divider max-sm:px-5 max-sm:py-3 max-sm:[&>td]:border-0 max-sm:[&>td]:p-0">
      <td className={td}>
        <Link
          to="/stok/$id"
          params={{ id: row.id }}
          className="font-medium text-foreground no-underline after:absolute after:inset-0 hover:underline"
        >
          {row.name}
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-faint">
          {row.location ?? null}
          {row.active ? null : <Badge>Nonaktif</Badge>}
        </div>
      </td>
      <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
        <span className={cn('font-medium', empty && 'text-faint')}>
          {formatQty(row.balance)} {row.unit}
        </span>
        {row.low ? (
          <div className="mt-0.5">
            <Badge tone="warn">Hampir habis</Badge>
          </div>
        ) : null}
      </td>
      {showValue ? (
        <>
          <td className={cn(td, 'text-right whitespace-nowrap tabular-nums max-sm:hidden')}>
            {row.avgCost ? formatRupiah(row.avgCost) : <span className="text-faint">—</span>}
          </td>
          <td className={cn(td, 'text-right whitespace-nowrap tabular-nums max-sm:hidden')}>
            {row.value ? formatRupiah(row.value) : <span className="text-faint">—</span>}
          </td>
        </>
      ) : null}
      <td className={cn(td, 'whitespace-nowrap text-muted-foreground max-sm:hidden')}>
        {row.lastMovedOn ? formatDate(row.lastMovedOn) : '—'}
      </td>
    </tr>
  )
}
