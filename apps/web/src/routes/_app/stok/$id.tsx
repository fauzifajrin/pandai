import { formatDecimalInput, formatQty, formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type { StockItemCreateData, StockMoveInput, StockMoveKind } from '@fabrikasi/core/schemas'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  Pencil,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { StockItemForm } from '@/components/stock-item-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { requireCan, useCan } from '@/lib/me'
import { projectsQuery } from '@/lib/projects'
import { formatDate } from '@/lib/quotes'
import { movementMeta, type StockItemDetail, stockItemQuery } from '@/lib/stock'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/stok/$id')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'stock.view'),
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(stockItemQuery(params.id)),
  component: StockItemPage,
})

const th =
  'border-b border-divider px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-3 py-3 align-top first:pl-5 last:pr-5'

const moveActions: { kind: StockMoveKind; label: string; icon: typeof Pencil }[] = [
  { kind: 'use', label: 'Ambil untuk proyek', icon: ArrowUpFromLine },
  { kind: 'return', label: 'Kembali dari proyek', icon: Undo2 },
  { kind: 'in', label: 'Stok masuk', icon: ArrowDownToLine },
  { kind: 'adjust', label: 'Opname', icon: ClipboardCheck },
]

function StockItemPage() {
  const { id } = Route.useParams()
  const { data: item } = useSuspenseQuery(stockItemQuery(id))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const can = useCan()
  const canEdit = can('stock.edit')
  const [moving, setMoving] = useState<StockMoveKind | null>(null)
  const [editing, setEditing] = useState(false)

  const refresh = async (next: StockItemDetail) => {
    queryClient.setQueryData(stockItemQuery(id).queryKey, next)
    await queryClient.invalidateQueries({ queryKey: ['stock', 'list'] })
    await queryClient.invalidateQueries({ queryKey: ['stock', 'project'] })
    await queryClient.invalidateQueries({ queryKey: ['projects'] })
    // A project's costs include the material it took from stock.
    await queryClient.invalidateQueries({ queryKey: ['cash', 'project'] })
  }
  const save = useMutation({
    mutationFn: async (json: StockItemCreateData) => {
      const { openingQty: _q, openingCost: _c, ...data } = json
      return (await ok(client.api.stock[':id'].$put({ param: { id }, json: data }))).json()
    },
    onSuccess: async (next) => {
      await refresh(next)
      setEditing(false)
    },
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.stock[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['stock', 'list'] })
      await navigate({ to: '/stok' })
    },
  })
  const undo = useMutation({
    mutationFn: async (movementId: string) =>
      (
        await ok(
          client.api.stock[':id'].movements[':movementId'].$delete({
            param: { id, movementId },
          }),
        )
      ).json(),
    onSuccess: refresh,
  })
  const low = item.active && item.minQty !== null && Number(item.balance) <= Number(item.minQty)
  const error = remove.error?.message ?? undo.error?.message

  return (
    <>
      <Breadcrumb items={[{ label: 'Stok material', to: '/stok' }, { label: item.name }]} />
      <PageHeader
        title={item.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>
              Stok{' '}
              <strong className="font-semibold text-foreground tabular-nums">
                {formatQty(item.balance)} {item.unit}
              </strong>
            </span>
            {low ? <Badge tone="warn">Hampir habis</Badge> : null}
            {item.active ? null : <Badge>Nonaktif</Badge>}
            {item.location ? <span>· {item.location}</span> : null}
          </span>
        }
        actions={
          canEdit && !editing ? (
            <>
              <Button
                variant="danger"
                disabled={remove.isPending}
                onClick={() => window.confirm(`Hapus ${item.name} dari stok?`) && remove.mutate()}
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
            <CardTitle>Ubah barang</CardTitle>
          </CardHeader>
          <StockItemForm
            defaultValues={{
              name: item.name,
              unit: item.unit,
              minQty: item.minQty ? formatDecimalInput(item.minQty) : '',
              location: item.location ?? '',
              notes: item.notes ?? '',
              active: item.active,
            }}
            isNew={false}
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
                {moveActions.map((a) => (
                  <Button
                    key={a.kind}
                    variant={moving === a.kind ? 'primary' : 'default'}
                    size="sm"
                    aria-pressed={moving === a.kind}
                    onClick={() => setMoving(moving === a.kind ? null : a.kind)}
                  >
                    <a.icon aria-hidden="true" />
                    {a.label}
                  </Button>
                ))}
              </div>
              {moving ? (
                <MoveForm
                  key={moving}
                  item={item}
                  kind={moving}
                  onDone={async (next) => {
                    await refresh(next)
                    setMoving(null)
                  }}
                  onCancel={() => setMoving(null)}
                />
              ) : null}
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Riwayat</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={cn(th, 'max-sm:hidden')}>
                      Tanggal
                    </th>
                    <th scope="col" className={th}>
                      Keterangan
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Jumlah
                    </th>
                    {canEdit ? (
                      <th scope="col" className={th}>
                        <span className="sr-only">Aksi</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {item.movements.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-muted-foreground">
                        Belum ada keluar-masuk barang.
                      </td>
                    </tr>
                  ) : (
                    item.movements.map((m) => {
                      const meta = movementMeta[m.kind]
                      const qty = Number(m.qty)
                      return (
                        <tr key={m.id}>
                          <td className={cn(td, 'whitespace-nowrap max-sm:hidden')}>
                            {formatDate(m.date)}
                          </td>
                          <td className={td}>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                              {m.project ? (
                                <Link
                                  to="/proyek/$id"
                                  params={{ id: m.project.id }}
                                  className="text-accent-foreground hover:underline"
                                >
                                  {m.project.number} · {m.project.name}
                                </Link>
                              ) : null}
                              {m.purchase && can('purchases.view') ? (
                                <Link
                                  to="/pembelian/$id"
                                  params={{ id: m.purchase.id }}
                                  className="text-accent-foreground tabular-nums hover:underline"
                                >
                                  {m.purchase.number}
                                </Link>
                              ) : m.purchase ? (
                                <span className="tabular-nums">{m.purchase.number}</span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-[13px] text-faint">
                              <span className="sm:hidden">{formatDate(m.date)} · </span>
                              {[m.notes, m.createdByName].filter(Boolean).join(' · ')}
                            </div>
                          </td>
                          <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                            <span className={cn('font-medium', qty < 0 ? 'text-err' : 'text-ok')}>
                              {qty > 0 ? '+' : '−'}
                              {formatQty(String(Math.abs(qty)))} {item.unit}
                            </span>
                            {m.unitCost ? (
                              <div className="text-[13px] text-faint">
                                @ {formatRupiah(m.unitCost)}
                              </div>
                            ) : null}
                          </td>
                          {canEdit ? (
                            <td className={cn(td, 'w-12 py-2')}>
                              {m.kind === 'purchase' ? null : (
                                <Button
                                  variant="danger"
                                  size="icon"
                                  aria-label={`Hapus catatan ${formatDate(m.date)}`}
                                  title="Hapus"
                                  disabled={undo.isPending}
                                  onClick={() =>
                                    window.confirm('Hapus catatan stok ini?') && undo.mutate(m.id)
                                  }
                                >
                                  <Trash2 />
                                </Button>
                              )}
                            </td>
                          ) : null}
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <dl className="grid gap-3 p-5 text-sm">
              <div className="grid gap-0.5">
                <dt className="text-[13px] text-faint">Stok sekarang</dt>
                <dd className="text-xl font-semibold tabular-nums">
                  {formatQty(item.balance)} {item.unit}
                </dd>
              </div>
              {item.minQty ? (
                <div className="grid gap-0.5">
                  <dt className="text-[13px] text-faint">Stok minimum</dt>
                  <dd className="tabular-nums">
                    {formatQty(item.minQty)} {item.unit}
                  </dd>
                </div>
              ) : null}
              {item.avgCost ? (
                <div className="grid gap-0.5">
                  <dt className="text-[13px] text-faint">Harga rata-rata</dt>
                  <dd className="tabular-nums">
                    {formatRupiah(item.avgCost)} / {item.unit}
                  </dd>
                </div>
              ) : null}
              {item.value ? (
                <div className="grid gap-0.5">
                  <dt className="text-[13px] text-faint">Nilai stok</dt>
                  <dd className="tabular-nums">{formatRupiah(item.value)}</dd>
                </div>
              ) : null}
              {item.material ? (
                <div className="grid gap-0.5">
                  <dt className="text-[13px] text-faint">Katalog material</dt>
                  <dd>{[item.material.name, item.material.spec].filter(Boolean).join(' ')}</dd>
                </div>
              ) : null}
              {item.notes ? (
                <div className="grid gap-0.5">
                  <dt className="text-[13px] text-faint">Catatan</dt>
                  <dd className="whitespace-pre-line text-muted-foreground">{item.notes}</dd>
                </div>
              ) : null}
            </dl>
          </Card>
        </aside>
      </div>
    </>
  )
}

const moveCopy: Record<StockMoveKind, { qty: string; submit: string; hint?: string }> = {
  use: { qty: 'Jumlah diambil', submit: 'Simpan pengambilan' },
  return: {
    qty: 'Jumlah dikembalikan',
    submit: 'Simpan',
    hint: 'Sisa material yang dibawa balik ke gudang; biaya proyek berkurang sebesar harga waktu diambil.',
  },
  in: {
    qty: 'Jumlah masuk',
    submit: 'Simpan',
    hint: 'Untuk barang yang tidak lewat PO, misalnya beli tunai di toko atau stok awal.',
  },
  adjust: {
    qty: 'Jumlah dihitung',
    submit: 'Simpan opname',
    hint: 'Isi hasil hitung fisik di gudang; selisihnya dicatat otomatis.',
  },
}

function MoveForm({
  item,
  kind,
  onDone,
  onCancel,
}: {
  item: StockItemDetail
  kind: StockMoveKind
  onDone: (next: StockItemDetail) => Promise<void>
  onCancel: () => void
}) {
  const needsProject = kind === 'use' || kind === 'return'
  const projects = useQuery({ ...projectsQuery('active'), enabled: needsProject })
  const [form, setForm] = useState<StockMoveInput>({
    kind,
    date: todayIn(),
    qty: kind === 'adjust' ? formatDecimalInput(item.balance) : '',
    projectId: '',
    unitCost: '',
    notes: '',
  })
  const move = useMutation({
    mutationFn: async (json: StockMoveInput) =>
      (await ok(client.api.stock[':id'].movements.$post({ param: { id: item.id }, json }))).json(),
    onSuccess: onDone,
  })
  const copy = moveCopy[kind]

  return (
    <form
      noValidate
      className="grid gap-4 border-t border-divider p-5"
      onSubmit={(e) => {
        e.preventDefault()
        move.mutate({ ...form, projectId: form.projectId || null })
      }}
    >
      {copy.hint ? <p className="text-[13px] text-muted-foreground">{copy.hint}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {needsProject ? (
          <Field id="moveProject" label="Proyek" className="sm:col-span-2">
            <Select
              id="moveProject"
              value={form.projectId ?? ''}
              onChange={(e) => setForm({ ...form, projectId: e.target.value })}
            >
              <option value="">Pilih proyek…</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.number} · {p.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field
          id="moveQty"
          label={`${copy.qty} (${item.unit})`}
          hint={
            kind === 'use'
              ? `Stok ${formatQty(item.balance)} ${item.unit}`
              : kind === 'adjust'
                ? `Tercatat ${formatQty(item.balance)} ${item.unit}`
                : undefined
          }
        >
          <Input
            id="moveQty"
            inputMode="decimal"
            className="text-right tabular-nums"
            value={form.qty}
            onChange={(e) => setForm({ ...form, qty: e.target.value })}
          />
        </Field>
        <Field id="moveDate" label="Tanggal">
          <Input
            id="moveDate"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </Field>
        {kind === 'in' ? (
          <Field
            id="moveCost"
            label={`Harga per ${item.unit} (Rp)`}
            hint="Kosongkan kalau tidak tahu"
          >
            <Input
              id="moveCost"
              inputMode="decimal"
              className="text-right tabular-nums"
              value={form.unitCost ?? ''}
              onChange={(e) => setForm({ ...form, unitCost: e.target.value })}
            />
          </Field>
        ) : null}
        <Field id="moveNotes" label="Catatan" className={kind === 'in' ? '' : 'sm:col-span-2'}>
          <Input
            id="moveNotes"
            value={form.notes ?? ''}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </Field>
      </div>
      {move.error ? (
        <p role="alert" className="text-sm text-err">
          {move.error.message}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={move.isPending}>
          {move.isPending ? 'Menyimpan…' : copy.submit}
        </Button>
      </div>
    </form>
  )
}
