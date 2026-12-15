import {
  type AssetCategory,
  type AssetStatus,
  assetCategories,
  assetCategoryLabel,
  assetStatuses,
  assetStatusLabel,
} from '@fabrikasi/core/asset-meta'
import { formatQty, formatRupiah } from '@fabrikasi/core/money'
import type { AssetData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Plus, Wrench } from 'lucide-react'
import { useState } from 'react'
import { AssetForm, emptyAsset } from '@/components/asset-form'
import { fileUrl } from '@/components/file-upload'
import {
  FilterBar,
  FilterSelect,
  FilterSummary,
  type ListSearch,
  listSearch,
  matchesText,
  SearchBox,
  searchOneOf,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { type AssetRow, assetQuery, assetStatusTone, assetsQuery, dueMeta } from '@/lib/assets'
import { requireCan, useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

const sorts = [
  { value: 'nama', label: 'Nama A–Z' },
  { value: 'servis', label: 'Servis paling mendesak' },
  { value: 'kode', label: 'Kode' },
  { value: 'nilai', label: 'Nilai beli terbesar' },
] as const
type Sort = (typeof sorts)[number]['value']

type Search = Omit<ListSearch, 'periode' | 'dari' | 'sampai'> & {
  servis?: boolean
  kategori?: AssetCategory
  kondisi?: AssetStatus
  /** A location name, or "proyek:<id>" for an asset out on a project. */
  lokasi?: string
  /** Also list assets no longer in use. */
  arsip?: boolean
}

const flag = (value: unknown) => (value === true || value === 'true' ? true : undefined)

export const Route = createFileRoute('/_app/aset/')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const { q, urut } = listSearch(search)
    return {
      q,
      urut,
      servis: flag(search.servis),
      kategori: searchOneOf(search.kategori, assetCategories),
      kondisi: searchOneOf(search.kondisi, assetStatuses),
      lokasi:
        typeof search.lokasi === 'string' && search.lokasi.trim()
          ? search.lokasi.slice(0, 80)
          : undefined,
      arsip: flag(search.arsip),
    }
  },
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'assets.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(assetsQuery),
  component: AssetsPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function AssetsPage() {
  const search = Route.useSearch()
  const { servis } = search
  const { data } = useSuspenseQuery(assetsQuery)
  const can = useCan()
  const canEdit = can('assets.edit')
  const showValue = data.value !== null
  const navigate = useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ from: Route.fullPath, search: (prev) => ({ ...prev, ...patch }), replace: true })
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)

  const create = useMutation({
    mutationFn: async (json: AssetData) => (await ok(client.api.assets.$post({ json }))).json(),
    onSuccess: async (asset) => {
      queryClient.setQueryData(assetQuery(asset.id).queryKey, asset)
      await queryClient.invalidateQueries({ queryKey: ['assets', 'list'] })
      setAdding(false)
      await navigate({ to: '/aset/$id', params: { id: asset.id } })
    },
  })

  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'nama'
  const filtered = Boolean(search.q || servis || search.kategori || search.kondisi || search.lokasi)
  // Retired assets show when asked for, by the toggle or by picking that condition.
  const visible = data.rows.filter(
    (r) => search.arsip || search.kondisi === 'retired' || r.status !== 'retired',
  )
  const rows = sortRows(
    visible.filter(
      (r) =>
        matchesText(
          search.q,
          r.name,
          r.code,
          r.brand,
          r.plateNumber,
          r.location,
          r.project?.number,
          r.project?.name,
        ) &&
        (!servis || r.due.state === 'overdue' || r.due.state === 'soon') &&
        (!search.kategori || r.category === search.kategori) &&
        (!search.kondisi || r.status === search.kondisi) &&
        (!search.lokasi ||
          (search.lokasi.startsWith('proyek:')
            ? r.project?.id === search.lokasi.slice(7)
            : !r.project && r.location === search.lokasi)),
    ),
    sort,
  )
  const retiredCount = data.rows.filter((r) => r.status === 'retired').length
  const usedCategories = assetCategories
    .filter((c) => data.rows.some((r) => r.category === c))
    .map((c) => ({ value: c, label: assetCategoryLabel[c] }))
  const usedStatuses = assetStatuses
    .filter((st) => data.rows.some((r) => r.status === st))
    .map((st) => ({ value: st, label: assetStatusLabel[st] }))
  const places = placesOf(data.rows)
  const sortOptions = showValue ? [...sorts] : sorts.filter((s) => s.value !== 'nilai')

  return (
    <>
      <PageHeader
        title="Aset & alat"
        description="Mesin las, genset, kendaraan dan bangunan: ada di mana, kapan harus diservis, dan berapa biayanya."
        actions={
          canEdit && !adding ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Tambah aset
            </Button>
          ) : null
        }
      />

      {adding ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Aset baru</CardTitle>
          </CardHeader>
          <AssetForm
            defaultValues={emptyAsset}
            isNew
            showValue={can('cash.view')}
            submitLabel="Simpan aset"
            pending={create.isPending}
            error={create.error?.message}
            onSubmit={(json) => create.mutate(json)}
            onCancel={() => setAdding(false)}
          />
        </Card>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {data.due > 0 || servis ? (
          <Link
            from={Route.fullPath}
            to="/aset"
            search={(prev) => ({ ...prev, servis: servis ? undefined : true })}
            aria-pressed={!!servis}
            className={cn(
              'rounded-full border px-3 py-1 text-[13px] font-medium no-underline',
              servis
                ? 'border-warn bg-warn-bg text-warn'
                : 'border-input text-muted-foreground hover:text-foreground',
            )}
          >
            {data.due} perlu servis
          </Link>
        ) : null}
        {retiredCount > 0 ? (
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={Boolean(search.arsip)}
              onChange={(e) => setSearch({ arsip: e.target.checked || undefined })}
            />
            Tampilkan yang tidak dipakai lagi ({retiredCount})
          </label>
        ) : null}
        {showValue && data.value && Number(data.value) > 0 ? (
          <p className="text-sm text-muted-foreground sm:ml-auto">
            Nilai beli{' '}
            <strong className="font-semibold text-foreground tabular-nums">
              {formatRupiah(data.value)}
            </strong>
          </p>
        ) : null}
      </div>
      <FilterBar>
        <SearchBox
          label="Cari aset"
          placeholder="Cari nama, kode, nopol, lokasi"
          value={search.q}
          onChange={(q) => setSearch({ q })}
        />
        {usedCategories.length > 1 ? (
          <FilterSelect
            label="Kategori"
            allLabel="Semua kategori"
            options={usedCategories}
            value={search.kategori}
            onChange={(kategori) => setSearch({ kategori: kategori as AssetCategory | undefined })}
          />
        ) : null}
        {usedStatuses.length > 1 ? (
          <FilterSelect
            label="Kondisi"
            allLabel="Semua kondisi"
            options={usedStatuses}
            value={search.kondisi}
            onChange={(kondisi) => setSearch({ kondisi: kondisi as AssetStatus | undefined })}
          />
        ) : null}
        {places.length || search.lokasi ? (
          <FilterSelect
            label="Ada di"
            allLabel="Semua lokasi"
            options={places}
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
        noun="aset"
        active={filtered}
        onReset={() =>
          navigate({
            to: '/aset',
            search: { urut: search.urut, arsip: search.arsip },
            replace: true,
          })
        }
      >
        {showValue && rows.some((r) => Number(r.purchasePrice ?? 0) > 0) ? (
          <span>
            Nilai beli{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(rows.reduce((sum, r) => sum + Number(r.purchasePrice ?? 0), 0))}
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
                  Aset
                </th>
                <th scope="col" className={th}>
                  Ada di
                </th>
                <th scope="col" className={th}>
                  Servis berikutnya
                </th>
                <th scope="col" className={th}>
                  Kondisi
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-muted-foreground">
                    {data.rows.length === 0
                      ? 'Belum ada aset. Catat mesin las, genset, kendaraan atau alat lain yang perlu diservis dan dilacak lokasinya.'
                      : filtered
                        ? 'Tidak ada aset yang cocok dengan filter.'
                        : 'Tidak ada aset yang cocok.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => <AssetTableRow key={row.id} row={row} />)
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

/** Where assets are: each location name, then each project they are out on. */
function placesOf(rows: AssetRow[]) {
  const locations = new Set<string>()
  const projects = new Map<string, string>()
  for (const r of rows) {
    if (r.project) projects.set(r.project.id, `Proyek ${r.project.number} · ${r.project.name}`)
    else if (r.location) locations.add(r.location)
  }
  return [
    ...[...locations].sort((a, b) => a.localeCompare(b, 'id')).map((l) => ({ value: l, label: l })),
    ...[...projects]
      .sort((a, b) => a[1].localeCompare(b[1], 'id'))
      .map(([id, label]) => ({ value: `proyek:${id}`, label })),
  ]
}

const dueRank = { overdue: 0, soon: 1, ok: 2, none: 3 } as const

function sortRows(rows: AssetRow[], sort: Sort) {
  const by: Record<Sort, (a: AssetRow, b: AssetRow) => number> = {
    nama: (a, b) => a.name.localeCompare(b.name, 'id'),
    // The server already puts each asset's most pressing schedule first.
    servis: (a, b) => dueRank[a.due.state] - dueRank[b.due.state],
    // Assets without a code go last.
    kode: (a, b) => (a.code ?? '\uffff').localeCompare(b.code ?? '\uffff', 'id', { numeric: true }),
    nilai: (a, b) => Number(b.purchasePrice ?? 0) - Number(a.purchasePrice ?? 0),
  }
  return [...rows].sort(by[sort])
}

function AssetTableRow({ row }: { row: AssetRow }) {
  const due = dueMeta[row.due.state]
  const sub = [
    row.code,
    row.brand,
    row.plateNumber,
    row.meterUnit && row.meterReading
      ? `${formatQty(row.meterReading)} ${row.meterUnit === 'km' ? 'km' : 'jam'}`
      : null,
  ].filter(Boolean)
  const where = row.project || row.location
  return (
    <tr className="relative hover:bg-subtle max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-x-3 max-sm:gap-y-1 max-sm:border-b max-sm:border-divider max-sm:px-5 max-sm:py-3 max-sm:[&>td]:border-0 max-sm:[&>td]:p-0">
      <td className={cn(td, 'max-sm:pl-0!')}>
        <div className="flex items-start gap-3">
          <div className="flex size-10 flex-none items-center justify-center overflow-hidden rounded-lg bg-subtle">
            {row.photoFileId ? (
              <img src={fileUrl(row.photoFileId)} alt="" className="size-full object-cover" />
            ) : (
              <Wrench className="size-4 text-faint" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <Link
              to="/aset/$id"
              params={{ id: row.id }}
              className="font-medium text-foreground no-underline after:absolute after:inset-0 hover:underline"
            >
              {row.name}
            </Link>
            <div className="text-[13px] text-faint">
              {sub.length > 0 ? sub.join(' · ') : assetCategoryLabel[row.category]}
            </div>
          </div>
        </div>
      </td>
      <td className={cn(td, 'max-sm:col-start-1 max-sm:pl-13!', !where && 'max-sm:hidden')}>
        {row.project ? (
          <span className="text-[13px] sm:text-sm">
            <span className="text-muted-foreground">Proyek </span>
            {row.project.number} · {row.project.name}
          </span>
        ) : (
          <span className="text-[13px] text-muted-foreground sm:text-sm">
            {row.location ?? '—'}
          </span>
        )}
      </td>
      <td
        className={cn(td, 'max-sm:col-start-1 max-sm:pl-13!', !row.due.schedule && 'max-sm:hidden')}
      >
        {row.due.schedule ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {row.due.state === 'ok' ? null : <Badge tone={due.tone}>{due.label}</Badge>}
            <span className="text-[13px] sm:text-sm">{row.due.schedule}</span>
            <span className="text-[13px] text-faint">{row.due.text}</span>
          </div>
        ) : (
          <span className="text-[13px] text-faint">—</span>
        )}
      </td>
      <td
        className={cn(td, 'max-sm:col-start-2 max-sm:row-start-1 max-sm:pr-0! max-sm:text-right')}
      >
        <Badge tone={assetStatusTone[row.status]}>{assetStatusLabel[row.status]}</Badge>
      </td>
    </tr>
  )
}
