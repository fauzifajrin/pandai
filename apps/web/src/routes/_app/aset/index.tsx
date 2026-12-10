import {
  type AssetCategory,
  assetCategories,
  assetCategoryLabel,
  assetStatusLabel,
} from '@fabrikasi/core/asset-meta'
import { formatQty, formatRupiah } from '@fabrikasi/core/money'
import type { AssetData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Plus, Search, Wrench } from 'lucide-react'
import { useState } from 'react'
import { AssetForm, emptyAsset } from '@/components/asset-form'
import { fileUrl } from '@/components/file-upload'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { type AssetRow, assetQuery, assetStatusTone, assetsQuery, dueMeta } from '@/lib/assets'
import { requireCan, useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/aset/')({
  validateSearch: (search: Record<string, unknown>): { servis?: boolean } =>
    search.servis === true || search.servis === 'true' ? { servis: true } : {},
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'assets.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(assetsQuery),
  component: AssetsPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function AssetsPage() {
  const { servis } = Route.useSearch()
  const { data } = useSuspenseQuery(assetsQuery)
  const can = useCan()
  const canEdit = can('assets.edit')
  const showValue = data.value !== null
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<AssetCategory | ''>('')
  const [retired, setRetired] = useState(false)

  const create = useMutation({
    mutationFn: async (json: AssetData) => (await ok(client.api.assets.$post({ json }))).json(),
    onSuccess: async (asset) => {
      queryClient.setQueryData(assetQuery(asset.id).queryKey, asset)
      await queryClient.invalidateQueries({ queryKey: ['assets', 'list'] })
      setAdding(false)
      await navigate({ to: '/aset/$id', params: { id: asset.id } })
    },
  })

  const needle = q.trim().toLowerCase()
  const rows = data.rows.filter(
    (r) =>
      (retired || r.status !== 'retired') &&
      (!servis || r.due.state === 'overdue' || r.due.state === 'soon') &&
      (!category || r.category === category) &&
      (!needle ||
        [r.name, r.code, r.brand, r.plateNumber, r.location, r.project?.name]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle)),
  )
  const retiredCount = data.rows.filter((r) => r.status === 'retired').length
  const usedCategories = assetCategories.filter((c) => data.rows.some((r) => r.category === c))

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
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari aset"
            placeholder="Cari nama, kode, nopol, lokasi"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {usedCategories.length > 1 ? (
          <Select
            aria-label="Kategori"
            className="w-auto"
            value={category}
            onChange={(e) => setCategory(e.target.value as AssetCategory | '')}
          >
            <option value="">Semua kategori</option>
            {usedCategories.map((c) => (
              <option key={c} value={c}>
                {assetCategoryLabel[c]}
              </option>
            ))}
          </Select>
        ) : null}
        {data.due > 0 || servis ? (
          <Link
            to="/aset"
            search={servis ? {} : { servis: true }}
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
              checked={retired}
              onChange={(e) => setRetired(e.target.checked)}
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
