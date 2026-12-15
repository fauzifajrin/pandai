import {
  type AssetStatus,
  assetCategoryLabel,
  assetStatuses,
  assetStatusLabel,
  meterLabel,
  meterUnitLabel,
  nextDueAfter,
  scheduleSuggestions,
} from '@fabrikasi/core/asset-meta'
import { guessCategoryName } from '@fabrikasi/core/cashbook'
import {
  formatDecimalInput,
  formatQty,
  formatRupiah,
  parseDecimalInput,
} from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type {
  AssetData,
  AssetMeterInput,
  AssetMoveInput,
  AssetScheduleInput,
  AssetServiceInput,
} from '@fabrikasi/core/schemas'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRightLeft,
  CalendarPlus,
  Check,
  Gauge,
  Pencil,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react'
import { useState } from 'react'
import { AssetForm, assetFormValues } from '@/components/asset-form'
import { Breadcrumb } from '@/components/breadcrumb'
import { fileUrl } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import {
  type AssetDetail,
  type AssetSchedule,
  assetQuery,
  assetStatusTone,
  dueMeta,
} from '@/lib/assets'
import { cashAccountsQuery, cashCategoriesQuery } from '@/lib/cash'
import { requireCan, useCan } from '@/lib/me'
import { projectsQuery } from '@/lib/projects'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'
import { vendorOptionsQuery } from '@/lib/vendors'

export const Route = createFileRoute('/_app/aset/$id')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'assets.view'),
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(assetQuery(params.id)),
  component: AssetPage,
})

const th =
  'border-b border-divider px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-3 py-3 align-top first:pl-5 last:pr-5'

type Panel =
  | { kind: 'move' }
  | { kind: 'service'; scheduleId?: string }
  | { kind: 'meter' }
  | { kind: 'schedule'; schedule?: AssetSchedule }

const reading = (value: string, unit: AssetDetail['meterUnit']) =>
  unit ? `${formatQty(value)} ${meterUnitLabel[unit]}` : formatQty(value)

function intervalText(s: AssetSchedule, unit: AssetDetail['meterUnit']) {
  const parts = [
    s.intervalMonths ? `tiap ${s.intervalMonths} bulan` : null,
    s.intervalMeter && unit ? `tiap ${reading(s.intervalMeter, unit)}` : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' atau ') : 'sekali'
}

function AssetPage() {
  const { id } = Route.useParams()
  const { data: asset } = useSuspenseQuery(assetQuery(id))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const can = useCan()
  const canEdit = can('assets.edit')
  const showValue = can('cash.view')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [editing, setEditing] = useState(false)

  const refresh = async (next: AssetDetail) => {
    queryClient.setQueryData(assetQuery(id).queryKey, next)
    await queryClient.invalidateQueries({ queryKey: ['assets', 'list'] })
    await queryClient.invalidateQueries({ queryKey: ['assets', 'project'] })
    await queryClient.invalidateQueries({ queryKey: ['cash'] })
  }
  const done = async (next: AssetDetail) => {
    await refresh(next)
    setPanel(null)
  }
  const save = useMutation({
    mutationFn: async (json: AssetData) =>
      (await ok(client.api.assets[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (next) => {
      await refresh(next)
      setEditing(false)
    },
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.assets[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: assetQuery(id).queryKey })
      await queryClient.invalidateQueries({ queryKey: ['assets', 'list'] })
      await navigate({ to: '/aset' })
    },
  })
  const undoMove = useMutation({
    mutationFn: async (childId: string) =>
      (
        await ok(client.api.assets[':id'].moves[':childId'].$delete({ param: { id, childId } }))
      ).json(),
    onSuccess: refresh,
  })
  const removeService = useMutation({
    mutationFn: async (childId: string) =>
      (
        await ok(client.api.assets[':id'].services[':childId'].$delete({ param: { id, childId } }))
      ).json(),
    onSuccess: refresh,
  })
  const removeSchedule = useMutation({
    mutationFn: async (childId: string) =>
      (
        await ok(client.api.assets[':id'].schedules[':childId'].$delete({ param: { id, childId } }))
      ).json(),
    onSuccess: refresh,
  })
  const error =
    remove.error?.message ??
    undoMove.error?.message ??
    removeService.error?.message ??
    removeSchedule.error?.message
  const retired = asset.status === 'retired'
  const toggle = (kind: 'move' | 'service' | 'meter') =>
    setPanel(panel?.kind === kind ? null : { kind })

  return (
    <>
      <Breadcrumb items={[{ label: 'Aset & alat', to: '/aset' }, { label: asset.name }]} />
      <PageHeader
        title={asset.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={assetStatusTone[asset.status]}>{assetStatusLabel[asset.status]}</Badge>
            {asset.due === 'overdue' || asset.due === 'soon' ? (
              <Badge tone={dueMeta[asset.due].tone}>
                {asset.due === 'overdue' ? 'Perlu servis' : 'Servis segera'}
              </Badge>
            ) : null}
            <span>
              {[asset.code, assetCategoryLabel[asset.category]].filter(Boolean).join(' · ')}
            </span>
            <span>·</span>
            {asset.project ? (
              <span>
                Di proyek{' '}
                <Link
                  to="/proyek/$id"
                  params={{ id: asset.project.id }}
                  className="text-accent-foreground hover:underline"
                >
                  {asset.project.number} · {asset.project.name}
                </Link>
              </span>
            ) : (
              <span>{asset.location ?? 'Lokasi belum diisi'}</span>
            )}
          </span>
        }
        actions={
          canEdit && !editing ? (
            <>
              <Button
                variant="danger"
                disabled={remove.isPending}
                onClick={() =>
                  window.confirm(
                    `Hapus ${asset.name} beserta jadwal dan riwayatnya? Kalau sudah dijual atau dibuang, lebih baik ubah kondisinya jadi "Tidak dipakai lagi".`,
                  ) && remove.mutate()
                }
              >
                <Trash2 aria-hidden="true" />
                Hapus
              </Button>
              <Button onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" />
                Ubah
              </Button>
            </>
          ) : null
        }
      />

      {error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}

      {editing ? (
        <Card className="mb-5">
          <CardHeader>
            <CardTitle>Ubah aset</CardTitle>
          </CardHeader>
          <AssetForm
            defaultValues={assetFormValues(asset)}
            isNew={false}
            showValue={showValue}
            submitLabel="Simpan"
            pending={save.isPending}
            error={save.error?.message}
            onSubmit={(json) => save.mutate(json)}
            onCancel={() => setEditing(false)}
          />
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          {canEdit ? (
            <Card>
              <div className="flex flex-wrap gap-2 p-4">
                <Button
                  size="sm"
                  variant={panel?.kind === 'service' ? 'primary' : 'default'}
                  aria-pressed={panel?.kind === 'service'}
                  onClick={() => toggle('service')}
                >
                  <Wrench aria-hidden="true" />
                  Catat servis
                </Button>
                {retired ? null : (
                  <Button
                    size="sm"
                    variant={panel?.kind === 'move' ? 'primary' : 'default'}
                    aria-pressed={panel?.kind === 'move'}
                    onClick={() => toggle('move')}
                  >
                    <ArrowRightLeft aria-hidden="true" />
                    {asset.project ? 'Pindah / kembalikan' : 'Bawa ke proyek'}
                  </Button>
                )}
                {asset.meterUnit ? (
                  <Button
                    size="sm"
                    variant={panel?.kind === 'meter' ? 'primary' : 'default'}
                    aria-pressed={panel?.kind === 'meter'}
                    onClick={() => toggle('meter')}
                  >
                    <Gauge aria-hidden="true" />
                    Catat {asset.meterUnit === 'km' ? 'km' : 'jam kerja'}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant={panel?.kind === 'schedule' && !panel.schedule ? 'primary' : 'default'}
                  aria-pressed={panel?.kind === 'schedule' && !panel.schedule}
                  onClick={() =>
                    setPanel(
                      panel?.kind === 'schedule' && !panel.schedule ? null : { kind: 'schedule' },
                    )
                  }
                >
                  <CalendarPlus aria-hidden="true" />
                  Tambah jadwal
                </Button>
              </div>
              {panel?.kind === 'move' ? (
                <MoveForm asset={asset} onDone={done} onCancel={() => setPanel(null)} />
              ) : panel?.kind === 'service' ? (
                <ServiceForm
                  key={panel.scheduleId ?? 'free'}
                  asset={asset}
                  scheduleId={panel.scheduleId}
                  onDone={done}
                  onCancel={() => setPanel(null)}
                />
              ) : panel?.kind === 'meter' ? (
                <MeterForm asset={asset} onDone={done} onCancel={() => setPanel(null)} />
              ) : panel?.kind === 'schedule' && !panel.schedule ? (
                <ScheduleForm asset={asset} onDone={done} onCancel={() => setPanel(null)} />
              ) : null}
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Jadwal servis & perpanjangan</CardTitle>
            </CardHeader>
            {asset.schedules.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground">
                Belum ada jadwal. Tambahkan servis berkala
                {asset.category === 'vehicle' ? ', pajak STNK atau KIR' : ''} supaya ada pengingat
                sebelum waktunya.
              </p>
            ) : (
              <ul className="divide-y divide-divider border-t border-divider">
                {asset.schedules.map((s) =>
                  panel?.kind === 'schedule' && panel.schedule?.id === s.id ? (
                    <li key={s.id}>
                      <ScheduleForm
                        asset={asset}
                        schedule={s}
                        onDone={done}
                        onCancel={() => setPanel(null)}
                      />
                    </li>
                  ) : (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-3.5"
                    >
                      <div className="min-w-[12rem] flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{s.name}</span>
                          {s.due.state === 'overdue' || s.due.state === 'soon' ? (
                            <Badge tone={dueMeta[s.due.state].tone}>
                              {dueMeta[s.due.state].label}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[13px] text-muted-foreground">
                          {s.nextDueOn || s.nextDueMeter ? (
                            <>
                              Berikutnya{' '}
                              {[
                                s.nextDueOn ? formatDate(s.nextDueOn) : null,
                                s.nextDueMeter
                                  ? `di ${reading(s.nextDueMeter, asset.meterUnit)}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' atau ')}
                              {s.dueText ? (
                                <span className="text-faint"> · {s.dueText}</span>
                              ) : null}
                            </>
                          ) : (
                            'Tidak ada jadwal berikutnya'
                          )}
                        </div>
                        <div className="text-[13px] text-faint">
                          {intervalText(s, asset.meterUnit)}
                          {s.lastDoneOn ? ` · terakhir ${formatDate(s.lastDoneOn)}` : ''}
                          {s.notes ? ` · ${s.notes}` : ''}
                        </div>
                      </div>
                      {canEdit ? (
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            onClick={() => setPanel({ kind: 'service', scheduleId: s.id })}
                          >
                            <Check aria-hidden="true" />
                            Sudah dikerjakan
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Ubah jadwal ${s.name}`}
                            title="Ubah"
                            onClick={() => setPanel({ kind: 'schedule', schedule: s })}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            size="icon"
                            variant="danger"
                            aria-label={`Hapus jadwal ${s.name}`}
                            title="Hapus"
                            disabled={removeSchedule.isPending}
                            onClick={() =>
                              window.confirm(`Hapus jadwal ${s.name}?`) &&
                              removeSchedule.mutate(s.id)
                            }
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  ),
                )}
              </ul>
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Riwayat servis</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={cn(th, 'max-sm:hidden')}>
                      Tanggal
                    </th>
                    <th scope="col" className={th}>
                      Pekerjaan
                    </th>
                    {showValue ? (
                      <th scope="col" className={cn(th, 'text-right')}>
                        Biaya
                      </th>
                    ) : null}
                    {canEdit ? (
                      <th scope="col" className={th}>
                        <span className="sr-only">Aksi</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {asset.services.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-muted-foreground">
                        Belum ada servis yang dicatat.
                      </td>
                    </tr>
                  ) : (
                    asset.services.map((s) => (
                      <tr key={s.id}>
                        <td className={cn(td, 'whitespace-nowrap max-sm:hidden')}>
                          {formatDate(s.date)}
                        </td>
                        <td className={td}>
                          <div className="font-medium">{s.title}</div>
                          <div className="mt-0.5 text-[13px] text-faint">
                            <span className="sm:hidden">{formatDate(s.date)} · </span>
                            {[
                              s.schedule?.name,
                              s.meterReading ? reading(s.meterReading, asset.meterUnit) : null,
                              s.vendor?.name,
                              s.notes,
                              s.createdByName,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </td>
                        {showValue ? (
                          <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                            {s.cost ? formatRupiah(s.cost) : <span className="text-faint">—</span>}
                            {s.paidFromCash ? (
                              <div className="mt-0.5">
                                {/* The cash entry page needs cash.edit or cash.record, not just cash.view. */}
                                {s.cashTransactionId && (can('cash.edit') || can('cash.record')) ? (
                                  <Link
                                    to="/kas/$id"
                                    params={{ id: s.cashTransactionId }}
                                    className="text-[13px] text-accent-foreground hover:underline"
                                  >
                                    Di kas
                                  </Link>
                                ) : (
                                  <Badge>Di kas</Badge>
                                )}
                              </div>
                            ) : null}
                          </td>
                        ) : null}
                        {canEdit ? (
                          <td className={cn(td, 'w-12 py-2')}>
                            <Button
                              variant="danger"
                              size="icon"
                              aria-label={`Hapus servis ${s.title}`}
                              title="Hapus"
                              disabled={removeService.isPending}
                              onClick={() =>
                                window.confirm(
                                  s.paidFromCash
                                    ? 'Hapus catatan servis ini? Transaksi kasnya ikut terhapus.'
                                    : 'Hapus catatan servis ini?',
                                ) && removeService.mutate(s.id)
                              }
                            >
                              <Trash2 />
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Riwayat lokasi</CardTitle>
            </CardHeader>
            {asset.moves.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground">
                Belum pernah dipindah. Catat waktu alat dibawa ke proyek supaya ketahuan ada di
                mana.
              </p>
            ) : (
              <ul className="divide-y divide-divider border-t border-divider">
                {asset.moves.map((m, i) => (
                  <li key={m.id} className="flex items-start gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1 text-sm">
                      <div>
                        {m.project ? (
                          <>
                            Ke proyek{' '}
                            <Link
                              to="/proyek/$id"
                              params={{ id: m.project.id }}
                              className="text-accent-foreground hover:underline"
                            >
                              {m.project.number} · {m.project.name}
                            </Link>
                          </>
                        ) : (
                          <>Kembali ke {m.location ?? 'tempat semula'}</>
                        )}
                      </div>
                      <div className="text-[13px] text-faint">
                        {[formatDate(m.date), m.notes, m.createdByName].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {canEdit && i === 0 ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Batalkan perpindahan terakhir"
                        title="Batalkan"
                        disabled={undoMove.isPending}
                        onClick={() =>
                          window.confirm('Batalkan perpindahan terakhir?') && undoMove.mutate(m.id)
                        }
                      >
                        <Undo2 />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="flex flex-col gap-5">
          <Card className="overflow-hidden">
            {asset.photoFileId ? (
              <a href={fileUrl(asset.photoFileId)} target="_blank" rel="noreferrer">
                <img
                  src={fileUrl(asset.photoFileId)}
                  alt={asset.name}
                  className="aspect-[4/3] w-full object-cover"
                />
              </a>
            ) : null}
            <dl className="grid gap-3 p-5 text-sm">
              <Detail label="Kategori">{assetCategoryLabel[asset.category]}</Detail>
              {asset.brand ? <Detail label="Merk / tipe">{asset.brand}</Detail> : null}
              {asset.plateNumber ? <Detail label="No. polisi">{asset.plateNumber}</Detail> : null}
              {asset.serialNumber ? (
                <Detail label={asset.category === 'vehicle' ? 'No. rangka' : 'No. seri'}>
                  {asset.serialNumber}
                </Detail>
              ) : null}
              {asset.meterUnit ? (
                <Detail label={meterLabel[asset.meterUnit]}>
                  {asset.meterReading ? (
                    <>
                      <span className="tabular-nums">
                        {reading(asset.meterReading, asset.meterUnit)}
                      </span>
                      {asset.meterReadOn ? (
                        <span className="text-faint"> · {formatDate(asset.meterReadOn)}</span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-faint">Belum dicatat</span>
                  )}
                </Detail>
              ) : null}
              {asset.project && asset.location ? (
                <Detail label="Biasanya di">{asset.location}</Detail>
              ) : null}
              {asset.purchasedOn ? (
                <Detail label="Tanggal beli">{formatDate(asset.purchasedOn)}</Detail>
              ) : null}
              {asset.purchasePrice ? (
                <Detail label="Harga beli">
                  <span className="tabular-nums">{formatRupiah(asset.purchasePrice)}</span>
                </Detail>
              ) : null}
              {asset.serviceCost && Number(asset.serviceCost.total) > 0 ? (
                <Detail label="Biaya servis">
                  <span className="tabular-nums">{formatRupiah(asset.serviceCost.thisYear)}</span>{' '}
                  <span className="text-faint">tahun ini</span>
                  <div className="text-[13px] text-faint tabular-nums">
                    Total {formatRupiah(asset.serviceCost.total)}
                  </div>
                </Detail>
              ) : null}
              {asset.notes ? (
                <Detail label="Catatan">
                  <span className="whitespace-pre-line text-muted-foreground">{asset.notes}</span>
                </Detail>
              ) : null}
            </dl>
          </Card>
        </aside>
      </div>
    </>
  )
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-[13px] text-faint">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function FormShell({
  hint,
  error,
  pending,
  submit,
  onCancel,
  onSubmit,
  children,
}: {
  hint?: string
  error?: string
  pending: boolean
  submit: string
  onCancel: () => void
  onSubmit: () => void
  children: React.ReactNode
}) {
  return (
    <form
      noValidate
      className="grid gap-4 border-t border-divider p-5"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      {hint ? <p className="text-[13px] text-muted-foreground">{hint}</p> : null}
      {children}
      {error ? (
        <p role="alert" className="text-sm text-err">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Menyimpan…' : submit}
        </Button>
      </div>
    </form>
  )
}

type FormProps = {
  asset: AssetDetail
  onDone: (next: AssetDetail) => Promise<void>
  onCancel: () => void
}

function MoveForm({ asset, onDone, onCancel }: FormProps) {
  const projects = useQuery(projectsQuery('active'))
  const [form, setForm] = useState<AssetMoveInput>({
    date: todayIn(),
    projectId: '',
    location: '',
    notes: '',
  })
  const move = useMutation({
    mutationFn: async (json: AssetMoveInput) =>
      (await ok(client.api.assets[':id'].moves.$post({ param: { id: asset.id }, json }))).json(),
    onSuccess: onDone,
  })
  const options = (projects.data ?? []).filter((p) => p.id !== asset.project?.id)
  return (
    <FormShell
      hint={
        asset.project
          ? 'Pindahkan ke proyek lain, atau kosongkan proyek untuk mencatat alat sudah kembali.'
          : undefined
      }
      error={move.error?.message}
      pending={move.isPending}
      submit="Simpan"
      onCancel={onCancel}
      onSubmit={() => move.mutate({ ...form, projectId: form.projectId || null })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="moveProject" label="Ke proyek" className="sm:col-span-2">
          <Select
            id="moveProject"
            value={form.projectId ?? ''}
            onChange={(e) => setForm({ ...form, projectId: e.target.value })}
          >
            <option value="">
              {asset.project ? `Kembali ke ${asset.location ?? 'workshop'}` : 'Pilih proyek…'}
            </option>
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.number} · {p.name}
              </option>
            ))}
          </Select>
        </Field>
        {form.projectId ? null : (
          <Field
            id="moveLocation"
            label={asset.project ? 'Ke tempat lain' : 'Atau pindah ke'}
            hint={
              asset.project
                ? `Kosongkan kalau kembali ke ${asset.location ?? 'tempat semula'}`
                : 'Mis. gudang belakang, dipinjam Pak Yadi'
            }
          >
            <Input
              id="moveLocation"
              value={form.location ?? ''}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </Field>
        )}
        <Field id="moveDate" label="Tanggal">
          <Input
            id="moveDate"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </Field>
        <Field id="moveNotes" label="Catatan" className={form.projectId ? '' : 'sm:col-span-2'}>
          <Input
            id="moveNotes"
            placeholder="Dibawa pakai pick up, dipegang Mandor Budi"
            value={form.notes ?? ''}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </Field>
      </div>
    </FormShell>
  )
}

function MeterForm({ asset, onDone, onCancel }: FormProps) {
  const unit = asset.meterUnit ?? 'km'
  const [form, setForm] = useState<AssetMeterInput>({ date: todayIn(), reading: '' })
  const save = useMutation({
    mutationFn: async (json: AssetMeterInput) =>
      (await ok(client.api.assets[':id'].meter.$post({ param: { id: asset.id }, json }))).json(),
    onSuccess: onDone,
  })
  return (
    <FormShell
      hint="Catat angka di odometer atau hour meter supaya jadwal servis per km/jam bisa dihitung."
      error={save.error?.message}
      pending={save.isPending}
      submit="Simpan"
      onCancel={onCancel}
      onSubmit={() => save.mutate(form)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="meterReading"
          label={meterLabel[unit]}
          hint={
            asset.meterReading
              ? `Terakhir ${reading(asset.meterReading, asset.meterUnit)}`
              : undefined
          }
        >
          <Input
            id="meterReading"
            inputMode="decimal"
            className="text-right tabular-nums"
            value={String(form.reading)}
            onChange={(e) => setForm({ ...form, reading: e.target.value })}
          />
        </Field>
        <Field id="meterDate" label="Tanggal">
          <Input
            id="meterDate"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </Field>
      </div>
    </FormShell>
  )
}

function ScheduleForm({
  asset,
  schedule,
  onDone,
  onCancel,
}: FormProps & { schedule?: AssetSchedule }) {
  const unit = asset.meterUnit
  const [form, setForm] = useState<AssetScheduleInput>({
    name: schedule?.name ?? '',
    intervalMonths: schedule?.intervalMonths ? String(schedule.intervalMonths) : '',
    intervalMeter: schedule?.intervalMeter ? formatDecimalInput(schedule.intervalMeter) : '',
    nextDueOn: schedule?.nextDueOn ?? '',
    nextDueMeter: schedule?.nextDueMeter ? formatDecimalInput(schedule.nextDueMeter) : '',
    notes: schedule?.notes ?? '',
  })
  const save = useMutation({
    mutationFn: async (json: AssetScheduleInput) =>
      schedule
        ? (
            await ok(
              client.api.assets[':id'].schedules[':childId'].$put({
                param: { id: asset.id, childId: schedule.id },
                json,
              }),
            )
          ).json()
        : (
            await ok(client.api.assets[':id'].schedules.$post({ param: { id: asset.id }, json }))
          ).json(),
    onSuccess: onDone,
  })
  const suggestions = scheduleSuggestions[asset.category].filter(
    (s) => !s.meter || unit || s.months,
  )
  const pickName = (name: string) => {
    const hit = suggestions.find((s) => s.name === name)
    setForm((f) => ({
      ...f,
      name,
      ...(hit && !schedule
        ? {
            intervalMonths: hit.months ? String(hit.months) : '',
            intervalMeter: hit.meter && unit ? formatDecimalInput(String(hit.meter)) : '',
          }
        : {}),
    }))
  }
  const listId = `schedule-names-${schedule?.id ?? 'new'}`
  return (
    <FormShell
      hint={
        schedule
          ? undefined
          : 'Untuk servis berkala, pajak & STNK, KIR, sertifikat alat angkat, atau apa pun yang harus diulang.'
      }
      error={save.error?.message}
      pending={save.isPending}
      submit={schedule ? 'Simpan jadwal' : 'Tambah jadwal'}
      onCancel={onCancel}
      onSubmit={() => save.mutate(form)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${listId}-name`} label="Nama jadwal" className="sm:col-span-2">
          <Input
            id={`${listId}-name`}
            list={listId}
            placeholder={suggestions[0]?.name}
            value={form.name}
            onChange={(e) => pickName(e.target.value)}
          />
          <datalist id={listId}>
            {suggestions.map((s) => (
              <option key={s.name} value={s.name} />
            ))}
          </datalist>
        </Field>
        <Field
          id={`${listId}-months`}
          label="Ulang tiap (bulan)"
          hint="Kosongkan kalau sekali saja"
        >
          <Input
            id={`${listId}-months`}
            inputMode="numeric"
            className="text-right tabular-nums"
            value={String(form.intervalMonths ?? '')}
            onChange={(e) => setForm({ ...form, intervalMonths: e.target.value })}
          />
        </Field>
        <Field
          id={`${listId}-due`}
          label="Jatuh tempo berikutnya"
          hint="Kosongkan untuk dihitung dari hari ini"
        >
          <Input
            id={`${listId}-due`}
            type="date"
            value={form.nextDueOn ?? ''}
            onChange={(e) => setForm({ ...form, nextDueOn: e.target.value })}
          />
        </Field>
        {unit ? (
          <>
            <Field
              id={`${listId}-meter`}
              label={`Atau tiap (${meterUnitLabel[unit]})`}
              hint="Mana yang lebih dulu tercapai"
            >
              <Input
                id={`${listId}-meter`}
                inputMode="decimal"
                className="text-right tabular-nums"
                value={String(form.intervalMeter ?? '')}
                onChange={(e) => setForm({ ...form, intervalMeter: e.target.value })}
              />
            </Field>
            <Field
              id={`${listId}-due-meter`}
              label={`Berikutnya di (${meterUnitLabel[unit]})`}
              hint={
                asset.meterReading
                  ? `Sekarang ${reading(asset.meterReading, unit)}; kosongkan untuk dihitung`
                  : 'Kosongkan untuk dihitung'
              }
            >
              <Input
                id={`${listId}-due-meter`}
                inputMode="decimal"
                className="text-right tabular-nums"
                value={String(form.nextDueMeter ?? '')}
                onChange={(e) => setForm({ ...form, nextDueMeter: e.target.value })}
              />
            </Field>
          </>
        ) : null}
        <Field id={`${listId}-notes`} label="Catatan" className="sm:col-span-2">
          <Input
            id={`${listId}-notes`}
            placeholder="Oli SAE 40, 6 liter"
            value={form.notes ?? ''}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </Field>
      </div>
    </FormShell>
  )
}

function ServiceForm({ asset, scheduleId, onDone, onCancel }: FormProps & { scheduleId?: string }) {
  const can = useCan()
  const showValue = can('cash.view')
  const canPay = showValue && can('cash.edit')
  const canPickVendor = can('vendors.view') || can('cash.record') || can('cash.edit')
  const vendors = useQuery({ ...vendorOptionsQuery, enabled: canPickVendor })
  const accounts = useQuery({ ...cashAccountsQuery, enabled: canPay })
  const categories = useQuery({ ...cashCategoriesQuery, enabled: canPay })
  const unit = asset.meterUnit
  const startSchedule = asset.schedules.find((s) => s.id === scheduleId)
  const [form, setForm] = useState({
    date: todayIn(),
    scheduleId: scheduleId ?? '',
    title: startSchedule?.name ?? '',
    meterReading: '',
    cost: '',
    vendorId: '',
    notes: '',
    status: (asset.status === 'repair' || asset.status === 'broken'
      ? 'active'
      : asset.status) as AssetStatus,
    pay: false,
    accountId: '',
    categoryId: '',
  })
  // The next due follows the date and reading until it's typed over.
  const [nextDue, setNextDue] = useState<{ on: string; meter: string } | null>(null)
  const schedule = asset.schedules.find((s) => s.id === form.scheduleId)
  const typedReading = parseDecimalInput(form.meterReading)
  const auto = schedule
    ? nextDueAfter(schedule, form.date, typedReading ?? asset.meterReading)
    : null
  const next = nextDue ?? {
    on: auto?.nextDueOn ?? '',
    meter: auto?.nextDueMeter ? formatDecimalInput(auto.nextDueMeter) : '',
  }

  const outCategories = (categories.data ?? []).filter((c) => c.direction === 'out' && !c.archived)
  const openAccounts = (accounts.data ?? []).filter((a) => !a.archived)
  const guessCategory = () => {
    const name = guessCategoryName(form.title, 'out') ?? 'Perawatan alat'
    return (
      outCategories.find((c) => c.name === name)?.id ??
      outCategories.find((c) => c.name === 'Perawatan alat')?.id ??
      outCategories[0]?.id ??
      ''
    )
  }

  const save = useMutation({
    mutationFn: async (json: AssetServiceInput) =>
      (await ok(client.api.assets[':id'].services.$post({ param: { id: asset.id }, json }))).json(),
    onSuccess: onDone,
  })
  const submit = () =>
    save.mutate({
      date: form.date,
      scheduleId: form.scheduleId || null,
      title: form.title,
      meterReading: form.meterReading,
      cost: form.cost,
      vendorId: form.vendorId || null,
      notes: form.notes,
      status: form.status,
      ...(schedule && nextDue ? { nextDueOn: nextDue.on, nextDueMeter: nextDue.meter } : {}),
      pay:
        form.pay && canPay
          ? {
              accountId: form.accountId || openAccounts[0]?.id || '',
              categoryId: form.categoryId || guessCategory(),
            }
          : null,
    })

  return (
    <FormShell
      error={save.error?.message}
      pending={save.isPending}
      submit="Simpan servis"
      onCancel={onCancel}
      onSubmit={submit}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {asset.schedules.length > 0 ? (
          <Field id="serviceSchedule" label="Untuk jadwal">
            <Select
              id="serviceSchedule"
              value={form.scheduleId}
              onChange={(e) => {
                const picked = asset.schedules.find((s) => s.id === e.target.value)
                setNextDue(null)
                setForm({
                  ...form,
                  scheduleId: e.target.value,
                  title:
                    !form.title || form.title === schedule?.name
                      ? (picked?.name ?? '')
                      : form.title,
                })
              }}
            >
              <option value="">Tidak terkait jadwal (perbaikan, dll.)</option>
              {asset.schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id="serviceDate" label="Tanggal">
          <Input
            id="serviceDate"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </Field>
        <Field id="serviceTitle" label="Yang dikerjakan" className="sm:col-span-2">
          <Input
            id="serviceTitle"
            placeholder="Ganti oli + filter, ganti kabel massa, perbaikan trafo"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </Field>
        {unit ? (
          <Field
            id="serviceMeter"
            label={meterLabel[unit]}
            hint={asset.meterReading ? `Terakhir ${reading(asset.meterReading, unit)}` : undefined}
          >
            <Input
              id="serviceMeter"
              inputMode="decimal"
              className="text-right tabular-nums"
              value={form.meterReading}
              onChange={(e) => setForm({ ...form, meterReading: e.target.value })}
            />
          </Field>
        ) : null}
        {canPickVendor ? (
          <Field id="serviceVendor" label="Bengkel / vendor">
            <Select
              id="serviceVendor"
              value={form.vendorId}
              onChange={(e) => setForm({ ...form, vendorId: e.target.value })}
            >
              <option value="">Dikerjakan sendiri / tidak dicatat</option>
              {(vendors.data ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {showValue ? (
          <Field id="serviceCost" label="Biaya (Rp)">
            <Input
              id="serviceCost"
              inputMode="decimal"
              className="text-right tabular-nums"
              value={form.cost}
              onChange={(e) => setForm({ ...form, cost: e.target.value })}
              onBlur={(e) => {
                const parsed = parseDecimalInput(e.target.value)
                if (parsed !== null) setForm({ ...form, cost: formatDecimalInput(parsed) })
              }}
            />
          </Field>
        ) : null}
        <Field id="serviceStatus" label="Kondisi setelahnya">
          <Select
            id="serviceStatus"
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value as AssetStatus })}
          >
            {assetStatuses.map((s) => (
              <option key={s} value={s}>
                {assetStatusLabel[s]}
              </option>
            ))}
          </Select>
        </Field>
        {schedule ? (
          <>
            <Field
              id="serviceNextOn"
              label="Jadwal berikutnya"
              hint={
                schedule.intervalMonths
                  ? `${schedule.intervalMonths} bulan dari tanggal servis`
                  : 'Kosongkan kalau tidak diulang'
              }
            >
              <Input
                id="serviceNextOn"
                type="date"
                value={next.on}
                onChange={(e) => setNextDue({ ...next, on: e.target.value })}
              />
            </Field>
            {unit && (schedule.intervalMeter || schedule.nextDueMeter) ? (
              <Field id="serviceNextMeter" label={`Atau di (${meterUnitLabel[unit]})`}>
                <Input
                  id="serviceNextMeter"
                  inputMode="decimal"
                  className="text-right tabular-nums"
                  value={next.meter}
                  onChange={(e) => setNextDue({ ...next, meter: e.target.value })}
                />
              </Field>
            ) : null}
          </>
        ) : null}
        <Field id="serviceNotes" label="Catatan" className="sm:col-span-2">
          <Input
            id="serviceNotes"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </Field>
      </div>
      {canPay ? (
        <div className="grid gap-3 rounded-lg bg-subtle p-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={form.pay}
              onChange={(e) =>
                setForm({
                  ...form,
                  pay: e.target.checked,
                  categoryId: form.categoryId || guessCategory(),
                  accountId: form.accountId || openAccounts[0]?.id || '',
                })
              }
            />
            Catat juga sebagai pengeluaran di kas
          </label>
          {form.pay ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="servicePayAccount" label="Dibayar dari">
                <Select
                  id="servicePayAccount"
                  value={form.accountId}
                  onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                >
                  {openAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="servicePayCategory" label="Kategori kas">
                <Select
                  id="servicePayCategory"
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                >
                  {outCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
        </div>
      ) : null}
    </FormShell>
  )
}
