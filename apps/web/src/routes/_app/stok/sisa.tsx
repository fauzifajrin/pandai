import { todayIn } from '@fabrikasi/core/numbering'
import {
  type OffcutData,
  type OffcutInput,
  type OffcutStatusInput,
  offcutInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { StockTabs } from '@/components/stock-tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { requireCan, useCan } from '@/lib/me'
import { projectsQuery } from '@/lib/projects'
import { formatDate } from '@/lib/quotes'
import { type Offcut, type OffcutView, offcutStatusMeta, offcutsQuery } from '@/lib/stock'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/stok/sisa')({
  validateSearch: (search: Record<string, unknown>): { view?: OffcutView } =>
    search.view === 'all' ? { view: 'all' } : {},
  loaderDeps: ({ search }) => ({ view: search.view ?? 'available' }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'stock.view'),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(offcutsQuery(deps.view)),
  component: OffcutsPage,
})

const emptyOffcut: OffcutInput = {
  description: '',
  size: '',
  qty: 1,
  location: '',
  sourceProjectId: null,
  notes: '',
}

function OffcutsPage() {
  const { view = 'available' } = Route.useSearch()
  const { data } = useSuspenseQuery(offcutsQuery(view))
  const can = useCan()
  const canEdit = can('stock.edit')
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['stock'] })
  const create = useMutation({
    mutationFn: async (json: OffcutData) =>
      (await ok(client.api.stock.offcuts.$post({ json }))).json(),
    onSuccess: async () => {
      await refresh()
      setAdding(false)
    },
  })

  const needle = q.trim().toLowerCase()
  const rows = data.filter(
    (o) =>
      !needle ||
      [o.description, o.size, o.location, o.sourceProject?.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle),
  )

  return (
    <>
      <PageHeader
        title="Stok material"
        description="Material di gudang, yang diambil untuk proyek, dan sisa potongan yang masih bisa dipakai."
        actions={
          canEdit && !adding ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Catat sisa potongan
            </Button>
          ) : null
        }
      />
      <StockTabs />

      {adding ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Sisa potongan baru</CardTitle>
          </CardHeader>
          <OffcutForm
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
            aria-label="Cari sisa potongan"
            placeholder="Cari barang, ukuran, lokasi"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <nav className="flex rounded-lg border border-input bg-card p-0.5" aria-label="Tampilan">
          {(
            [
              ['available', 'Tersedia'],
              ['all', 'Semua'],
            ] as const
          ).map(([value, label]) => (
            <Link
              key={value}
              to="/stok/sisa"
              search={value === 'all' ? { view: 'all' } : {}}
              aria-pressed={view === value}
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium text-muted-foreground no-underline hover:text-foreground',
                view === value && 'bg-accent text-accent-foreground',
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-muted-foreground">
            {data.length === 0
              ? 'Belum ada sisa potongan. Catat potongan pipa, hollow atau plat yang masih bisa dipakai, supaya tidak beli baru.'
              : 'Tidak ada yang cocok.'}
          </p>
        ) : (
          <ul className="divide-y divide-divider">
            {rows.map((o) => (
              <OffcutRow key={o.id} offcut={o} canEdit={canEdit} onChange={refresh} />
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function OffcutForm({
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  pending: boolean
  error?: string | null
  onSubmit: (data: OffcutData) => void
  onCancel: () => void
}) {
  const projects = useQuery(projectsQuery('active'))
  const form = useForm<OffcutInput, unknown, OffcutData>({
    resolver: zodResolver(offcutInput),
    defaultValues: emptyOffcut,
  })
  const { errors } = form.formState
  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 p-5">
      {error ? (
        <p role="alert" className="rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem_6rem]">
        <Field id="offcutDescription" label="Barang" error={errors.description?.message}>
          <Input
            id="offcutDescription"
            placeholder='Pipa SUS 304 1,5" x 1,2 mm'
            aria-invalid={!!errors.description}
            {...form.register('description')}
          />
        </Field>
        <Field id="offcutSize" label="Ukuran" error={errors.size?.message}>
          <Input
            id="offcutSize"
            placeholder="2,4 m"
            aria-invalid={!!errors.size}
            {...form.register('size')}
          />
        </Field>
        <Field id="offcutQty" label="Jumlah" error={errors.qty?.message}>
          <Input
            id="offcutQty"
            inputMode="numeric"
            className="text-right tabular-nums"
            {...form.register('qty')}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="offcutSource" label="Sisa dari proyek">
          <Select
            id="offcutSource"
            {...form.register('sourceProjectId', { setValueAs: (v: string) => v || null })}
          >
            <option value="">—</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.number} · {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="offcutLocation" label="Lokasi">
          <Input id="offcutLocation" placeholder="Rak sisa" {...form.register('location')} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Menyimpan…' : 'Simpan'}
        </Button>
      </div>
    </form>
  )
}

function OffcutRow({
  offcut,
  canEdit,
  onChange,
}: {
  offcut: Offcut
  canEdit: boolean
  onChange: () => Promise<void>
}) {
  const [using, setUsing] = useState(false)
  const [projectId, setProjectId] = useState('')
  const [date, setDate] = useState(todayIn())
  const projects = useQuery({ ...projectsQuery('active'), enabled: using })
  const meta = offcutStatusMeta[offcut.status]
  const setStatus = useMutation({
    mutationFn: async (json: OffcutStatusInput) =>
      ok(client.api.stock.offcuts[':id'].status.$post({ param: { id: offcut.id }, json })),
    onSuccess: async () => {
      setUsing(false)
      await onChange()
    },
  })
  const remove = useMutation({
    mutationFn: async () =>
      ok(client.api.stock.offcuts[':id'].$delete({ param: { id: offcut.id } })),
    onSuccess: onChange,
  })
  const error = setStatus.error?.message ?? remove.error?.message

  return (
    <li className="grid gap-2 px-5 py-3.5 text-sm">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{offcut.description}</span>
            <span className="tabular-nums text-muted-foreground">
              {offcut.size} × {offcut.qty}
            </span>
            {offcut.status === 'available' ? null : <Badge tone={meta.tone}>{meta.label}</Badge>}
          </div>
          <div className="text-[13px] text-faint">
            {[
              offcut.location,
              offcut.sourceProject ? `sisa ${offcut.sourceProject.number}` : null,
              offcut.usedProject
                ? `dipakai ${offcut.usedProject.number}${offcut.usedOn ? `, ${formatDate(offcut.usedOn)}` : ''}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ') || '—'}
          </div>
        </div>
        {canEdit && !using ? (
          <div className="flex gap-1">
            {offcut.status === 'available' ? (
              <>
                <Button size="sm" onClick={() => setUsing(true)}>
                  Pakai
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={setStatus.isPending}
                  onClick={() => setStatus.mutate({ action: 'scrap' })}
                >
                  Buang
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                disabled={setStatus.isPending}
                onClick={() => setStatus.mutate({ action: 'restore' })}
              >
                Kembalikan
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={remove.isPending}
              onClick={() => window.confirm('Hapus catatan sisa potongan ini?') && remove.mutate()}
            >
              Hapus
            </Button>
          </div>
        ) : null}
      </div>
      {using ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setStatus.mutate({ action: 'use', projectId, date })
          }}
        >
          <Field id={`use-${offcut.id}`} label="Dipakai untuk proyek" className="min-w-56 flex-1">
            <Select
              id={`use-${offcut.id}`}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">Pilih proyek…</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.number} · {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`used-on-${offcut.id}`} label="Tanggal" className="w-40">
            <Input
              id={`used-on-${offcut.id}`}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Button variant="ghost" onClick={() => setUsing(false)}>
            Batal
          </Button>
          <Button type="submit" variant="primary" disabled={setStatus.isPending || !projectId}>
            Simpan
          </Button>
        </form>
      ) : null}
      {error ? <p className="text-sm text-err">{error}</p> : null}
    </li>
  )
}
