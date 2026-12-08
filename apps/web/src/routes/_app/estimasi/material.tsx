import {
  type MaterialCategory,
  type MaterialForm as MaterialShape,
  materialCategories,
  materialCategoryLabel,
  materialFormLabel,
  materialForms,
  priceUnitLabel,
} from '@fabrikasi/core/costing'
import { formatDecimalInput, isEqual, parseDecimalInput } from '@fabrikasi/core/money'
import { type MaterialData, type MaterialInput, materialInput } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { FileSpreadsheet, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { type FieldPath, useForm, useWatch } from 'react-hook-form'
import { EstimateTabs } from '@/components/estimate-tabs'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { type Material, materialSize, materialsQuery } from '@/lib/estimates'
import { downloadXlsx } from '@/lib/excel'
import { requireCan, useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/estimasi/material')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'costing.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(materialsQuery),
  component: MaterialsPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-2 align-middle first:pl-5 last:pr-5'

function MaterialsPage() {
  const { data } = useSuspenseQuery(materialsQuery)
  const can = useCan()
  const canEdit = can('costing.edit')
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<MaterialCategory | ''>('')
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  // Prices typed in the table, by material id, until saved.
  const [prices, setPrices] = useState<Record<string, string>>({})

  const needle = q.trim().toLowerCase()
  const rows = data.filter(
    (m) =>
      (showInactive || m.active) &&
      (!category || m.category === category) &&
      (!needle || `${m.name} ${m.spec ?? ''}`.toLowerCase().includes(needle)),
  )
  const unpriced = data.filter((m) => m.active && isEqual(m.price, 0)).length

  const changed = Object.entries(prices).flatMap(([id, typed]) => {
    const parsed = parseDecimalInput(typed)
    const current = data.find((m) => m.id === id)
    return parsed !== null && current && !isEqual(parsed, current.price)
      ? [{ id, price: parsed }]
      : []
  })
  const invalid = Object.values(prices).some((typed) => parseDecimalInput(typed) === null)

  const savePrices = useMutation({
    mutationFn: async () =>
      (await ok(client.api.materials.prices.$put({ json: { prices: changed } }))).json(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['costing'] })
      setPrices({})
    },
  })

  return (
    <>
      <PageHeader
        title="Estimasi HPP"
        description="Harga di katalog dipakai saat material dipilih di estimasi. Berat per meter atau per m² dipakai untuk hitung tonase."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportMaterials(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {canEdit && editing !== 'new' ? (
              <Button variant="primary" onClick={() => setEditing('new')}>
                <Plus aria-hidden="true" />
                Tambah material
              </Button>
            ) : null}
          </>
        }
      />
      <EstimateTabs />

      {unpriced > 0 ? (
        <p className="mb-4 rounded-lg border border-warn/20 bg-warn-bg px-4 py-3 text-sm text-warn">
          {unpriced} material aktif belum ada harganya. Isi harga dari supplier supaya HPP tidak
          kurang hitung.
        </p>
      ) : null}

      {editing === 'new' ? <MaterialForm onDone={() => setEditing(null)} /> : null}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari material"
            placeholder="Cari nama atau ukuran"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select
          aria-label="Kategori"
          className="w-auto"
          value={category}
          onChange={(e) => setCategory(e.target.value as MaterialCategory | '')}
        >
          <option value="">Semua kategori</option>
          {materialCategories.map((c) => (
            <option key={c} value={c}>
              {materialCategoryLabel[c]}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          Tampilkan nonaktif
        </label>
      </div>

      {rows.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          Tidak ada material yang cocok.
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
              <thead className="hidden sm:table-header-group">
                <tr>
                  <th scope="col" className={th}>
                    Material
                  </th>
                  <th scope="col" className={th}>
                    Berat &amp; stok
                  </th>
                  <th scope="col" className={cn(th, 'text-right')}>
                    Harga
                  </th>
                  <th scope="col" className={th}>
                    <span className="sr-only">Aksi</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m, i) => (
                  <Fragment key={m.id}>
                    {rows[i - 1]?.category !== m.category ? (
                      <tr>
                        <th
                          scope="colgroup"
                          colSpan={4}
                          className="border-b border-divider bg-subtle/70 px-5 py-2 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                        >
                          {materialCategoryLabel[m.category]}
                        </th>
                      </tr>
                    ) : null}
                    {editing === m.id ? (
                      <tr>
                        <td colSpan={4} className="border-b border-divider p-0">
                          <MaterialForm material={m} onDone={() => setEditing(null)} />
                        </td>
                      </tr>
                    ) : (
                      <tr className="grid grid-cols-[1fr_auto] gap-x-3 px-4 py-2 sm:table-row sm:p-0">
                        <td
                          className={cn(
                            td,
                            'border-0 p-0 first:pl-0 sm:border-b sm:px-4 sm:py-2 sm:first:pl-5',
                          )}
                        >
                          <div className="flex items-center gap-2 font-medium">
                            {m.name}
                            {m.active ? null : <Badge>Nonaktif</Badge>}
                          </div>
                          <div className="text-xs text-faint">
                            {[m.spec, m.uses ? `dipakai ${m.uses}×` : null]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </td>
                        <td
                          className={cn(
                            td,
                            'col-start-1 border-0 p-0 text-xs text-muted-foreground tabular-nums sm:border-b sm:px-4 sm:py-2 sm:text-sm',
                          )}
                        >
                          {materialSize(m) || '—'}
                        </td>
                        <td
                          className={cn(
                            td,
                            'col-start-2 row-span-2 row-start-1 border-0 p-0 sm:border-b sm:px-4 sm:py-2',
                          )}
                        >
                          <div className="flex items-center justify-end gap-1.5">
                            {canEdit ? (
                              <Input
                                aria-label={`Harga ${m.name}`}
                                inputMode="decimal"
                                className={cn(
                                  'h-8 w-32 text-right tabular-nums',
                                  isEqual(m.price, 0) && prices[m.id] === undefined
                                    ? 'border-warn/50'
                                    : '',
                                )}
                                aria-invalid={
                                  prices[m.id] !== undefined &&
                                  parseDecimalInput(prices[m.id] ?? '') === null
                                }
                                value={prices[m.id] ?? formatDecimalInput(m.price)}
                                onChange={(e) =>
                                  setPrices((p) => ({ ...p, [m.id]: e.target.value }))
                                }
                                onBlur={(e) => {
                                  const parsed = parseDecimalInput(e.target.value)
                                  if (parsed !== null) {
                                    setPrices((p) => ({ ...p, [m.id]: formatDecimalInput(parsed) }))
                                  }
                                }}
                              />
                            ) : (
                              <span className="tabular-nums">{formatDecimalInput(m.price)}</span>
                            )}
                            <span className="w-14 text-xs text-faint">/{priceUnitLabel(m)}</span>
                          </div>
                        </td>
                        <td className={cn(td, 'hidden w-12 sm:table-cell')}>
                          {canEdit ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Ubah ${m.name}`}
                              title="Ubah"
                              onClick={() => setEditing(m.id)}
                            >
                              <Pencil />
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {changed.length > 0 || invalid ? (
        <div className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-card border border-border bg-card px-4 py-3 shadow-card">
          <span className="mr-auto text-sm">
            {invalid ? (
              <span className="text-err">Ada harga yang bukan angka.</span>
            ) : (
              <>
                <strong className="font-semibold">{changed.length}</strong> harga diubah
              </>
            )}
            {savePrices.error ? (
              <span className="ml-2 text-err">{savePrices.error.message}</span>
            ) : null}
          </span>
          <Button variant="ghost" onClick={() => setPrices({})} disabled={savePrices.isPending}>
            Batalkan
          </Button>
          <Button
            variant="primary"
            disabled={invalid || changed.length === 0 || savePrices.isPending}
            onClick={() => savePrices.mutate()}
          >
            {savePrices.isPending ? 'Menyimpan…' : 'Simpan harga'}
          </Button>
        </div>
      ) : null}
    </>
  )
}

const blank: MaterialInput = {
  category: 'other',
  name: '',
  spec: '',
  form: 'unit',
  weightPerUnit: '',
  stockLength: '6',
  sheetWidth: '1,22',
  sheetLength: '2,44',
  unit: 'pcs',
  priceBasis: 'unit',
  price: '0',
  active: true,
}

const optional = (v: string | null) => (v === null ? '' : formatDecimalInput(v))

function MaterialForm({ material, onDone }: { material?: Material; onDone: () => void }) {
  const queryClient = useQueryClient()
  const form = useForm<MaterialInput, unknown, MaterialData>({
    resolver: zodResolver(materialInput),
    defaultValues: material
      ? {
          category: material.category,
          name: material.name,
          spec: material.spec ?? '',
          form: material.form,
          weightPerUnit: optional(material.weightPerUnit),
          stockLength: optional(material.stockLength) || '6',
          sheetWidth: optional(material.sheetWidth) || '1,22',
          sheetLength: optional(material.sheetLength) || '2,44',
          unit: material.unit,
          priceBasis: material.priceBasis,
          price: formatDecimalInput(material.price),
          active: material.active,
        }
      : blank,
  })
  const { errors } = form.formState
  const shape = useWatch({ control: form.control, name: 'form' }) as MaterialShape
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ['costing'] })
    onDone()
  }
  const save = useMutation({
    mutationFn: async (json: MaterialData) =>
      material
        ? (await ok(client.api.materials[':id'].$put({ param: { id: material.id }, json }))).json()
        : (await ok(client.api.materials.$post({ json }))).json(),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => ok(client.api.materials[':id'].$delete({ param: { id } })),
    onSuccess: done,
  })
  const prefix = material ? `material-${material.id}` : 'material-new'
  const decimal = (name: FieldPath<MaterialInput>) =>
    form.register(name, {
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(e.target.value)
        if (parsed !== null) form.setValue(name, formatDecimalInput(parsed))
      },
    })

  const body = (
    <form
      noValidate
      onSubmit={form.handleSubmit((data) => save.mutate(data))}
      className="grid gap-4 p-5 sm:grid-cols-4"
    >
      <Field id={`${prefix}-category`} label="Kategori">
        <Select id={`${prefix}-category`} {...form.register('category')}>
          {materialCategories.map((c) => (
            <option key={c} value={c}>
              {materialCategoryLabel[c]}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        id={`${prefix}-name`}
        label="Nama"
        error={errors.name?.message}
        className="sm:col-span-2"
      >
        <Input
          id={`${prefix}-name`}
          placeholder="Misal: Plat bordes 3,2 mm"
          aria-invalid={!!errors.name}
          {...form.register('name')}
        />
      </Field>
      <Field id={`${prefix}-spec`} label="Grade / spesifikasi">
        <Input id={`${prefix}-spec`} placeholder="SS400" {...form.register('spec')} />
      </Field>
      <Field id={`${prefix}-form`} label="Dibeli per">
        <Select
          id={`${prefix}-form`}
          {...form.register('form', {
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
              const next = e.target.value as MaterialShape
              form.setValue('priceBasis', next === 'unit' ? 'unit' : 'stock')
              form.setValue(
                'unit',
                next === 'length' ? 'batang' : next === 'sheet' ? 'lembar' : 'pcs',
              )
            },
          })}
        >
          {materialForms.map((f) => (
            <option key={f} value={f}>
              {materialFormLabel[f]}
            </option>
          ))}
        </Select>
      </Field>
      {shape !== 'unit' ? (
        <>
          <Field
            id={`${prefix}-weight`}
            label={shape === 'sheet' ? 'Berat (kg/m²)' : 'Berat (kg/m)'}
            error={errors.weightPerUnit?.message}
          >
            <Input
              id={`${prefix}-weight`}
              inputMode="decimal"
              className="text-right tabular-nums"
              aria-invalid={!!errors.weightPerUnit}
              {...decimal('weightPerUnit')}
            />
          </Field>
          {shape === 'length' ? (
            <Field
              id={`${prefix}-stock`}
              label="Panjang batang (m)"
              error={errors.stockLength?.message}
            >
              <Input
                id={`${prefix}-stock`}
                inputMode="decimal"
                list="stock-lengths"
                className="text-right tabular-nums"
                aria-invalid={!!errors.stockLength}
                {...decimal('stockLength')}
              />
              <datalist id="stock-lengths">
                <option value="6" />
                <option value="12" />
              </datalist>
            </Field>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Field id={`${prefix}-sw`} label="Lebar (m)" error={errors.sheetWidth?.message}>
                <Input
                  id={`${prefix}-sw`}
                  inputMode="decimal"
                  className="text-right tabular-nums"
                  aria-invalid={!!errors.sheetWidth}
                  {...decimal('sheetWidth')}
                />
              </Field>
              <Field id={`${prefix}-sl`} label="Panjang (m)" error={errors.sheetLength?.message}>
                <Input
                  id={`${prefix}-sl`}
                  inputMode="decimal"
                  className="text-right tabular-nums"
                  aria-invalid={!!errors.sheetLength}
                  {...decimal('sheetLength')}
                />
              </Field>
            </div>
          )}
        </>
      ) : (
        <Field id={`${prefix}-unit`} label="Satuan" error={errors.unit?.message}>
          <Input
            id={`${prefix}-unit`}
            list="material-units"
            aria-invalid={!!errors.unit}
            {...form.register('unit')}
          />
          <datalist id="material-units">
            {['pcs', 'kg', 'm', 'm²', 'set', 'tabung', 'galon', 'liter', 'roll'].map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </Field>
      )}
      {shape !== 'unit' ? (
        <Field id={`${prefix}-basis`} label="Harga per" error={errors.priceBasis?.message}>
          <Select id={`${prefix}-basis`} {...form.register('priceBasis')}>
            <option value="kg">kg</option>
            <option value="stock">{shape === 'sheet' ? 'lembar' : 'batang'}</option>
          </Select>
        </Field>
      ) : null}
      <Field id={`${prefix}-price`} label="Harga" error={errors.price?.message}>
        <Input
          id={`${prefix}-price`}
          inputMode="decimal"
          className="text-right tabular-nums"
          aria-invalid={!!errors.price}
          {...decimal('price')}
        />
      </Field>
      {material ? (
        <label className="flex items-center gap-2 self-center text-sm sm:col-span-4">
          <input type="checkbox" className="size-4 accent-primary" {...form.register('active')} />
          Aktif (muncul di pilihan material estimasi)
        </label>
      ) : null}
      {save.error || remove.error ? (
        <p role="alert" className="text-sm text-err sm:col-span-4">
          {save.error?.message ?? remove.error?.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-4">
        {material && material.uses === 0 ? (
          <Button
            variant="ghost"
            className="mr-auto text-err hover:text-err"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Hapus ${material.name} dari katalog?`)) remove.mutate(material.id)
            }}
          >
            <Trash2 aria-hidden="true" />
            Hapus
          </Button>
        ) : null}
        <Button onClick={onDone}>Batal</Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : material ? 'Simpan' : 'Tambah material'}
        </Button>
      </div>
    </form>
  )

  if (material) return <div className="bg-subtle/60">{body}</div>
  return (
    <Card className="mb-5">
      <CardHeader>
        <CardTitle>Material baru</CardTitle>
      </CardHeader>
      {body}
    </Card>
  )
}

function exportMaterials(rows: Material[]) {
  const num = (v: string | null) => (v === null ? null : Number(v))
  return downloadXlsx(
    'Katalog material.xlsx',
    [
      { header: 'Kategori', width: 14 },
      { header: 'Nama', width: 32 },
      { header: 'Spesifikasi', width: 12 },
      { header: 'Berat (kg/m atau kg/m²)', width: 12, format: '#,##0.00' },
      { header: 'Panjang batang (m)', width: 10, format: '0.##' },
      { header: 'Lembar (m)', width: 12 },
      { header: 'Harga', width: 14, format: '#,##0' },
      { header: 'Per', width: 10 },
      { header: 'Aktif', width: 8 },
    ],
    rows.map((m) => [
      materialCategoryLabel[m.category],
      m.name,
      m.spec,
      num(m.weightPerUnit),
      num(m.stockLength),
      m.form === 'sheet'
        ? `${formatDecimalInput(m.sheetWidth ?? '0')} × ${formatDecimalInput(m.sheetLength ?? '0')}`
        : null,
      Number(m.price),
      priceUnitLabel(m),
      m.active ? 'Ya' : 'Tidak',
    ]),
  )
}
