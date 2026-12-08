import {
  costSectionLabel,
  lineBasisLabel,
  type RateBasis,
  rateBases,
  rateSections,
} from '@fabrikasi/core/costing'
import { formatDecimalInput, isEqual, parseDecimalInput } from '@fabrikasi/core/money'
import {
  type ServiceRateData,
  type ServiceRateInput,
  serviceRateInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { FileSpreadsheet, Pencil, Plus, Trash2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { EstimateTabs } from '@/components/estimate-tabs'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { type ServiceRate, serviceRatesQuery } from '@/lib/estimates'
import { downloadXlsx } from '@/lib/excel'
import { requireCan, useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/estimasi/tarif')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'costing.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(serviceRatesQuery),
  component: RatesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-2 align-middle first:pl-5 last:pr-5'

const rateUnit = (r: { basis: RateBasis; unit: string }) =>
  r.basis === 'per_kg' ? 'kg berat' : r.unit

function RatesPage() {
  const { data } = useSuspenseQuery(serviceRatesQuery)
  const canEdit = useCan()('costing.edit')
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<string | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  // Prices typed in the table, by rate id, until saved.
  const [prices, setPrices] = useState<Record<string, string>>({})

  const rows = data.filter((r) => showInactive || r.active)
  const unpriced = data.filter((r) => r.active && isEqual(r.price, 0)).length
  const inactive = data.filter((r) => !r.active).length

  const changed = Object.entries(prices).flatMap(([id, typed]) => {
    const parsed = parseDecimalInput(typed)
    const current = data.find((r) => r.id === id)
    return parsed !== null && current && !isEqual(parsed, current.price)
      ? [{ id, price: parsed }]
      : []
  })
  const invalid = Object.values(prices).some((typed) => parseDecimalInput(typed) === null)

  const savePrices = useMutation({
    mutationFn: async () =>
      (await ok(client.api['service-rates'].prices.$put({ json: { prices: changed } }))).json(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: serviceRatesQuery.queryKey })
      setPrices({})
    },
  })

  return (
    <>
      <PageHeader
        title="Estimasi HPP"
        description="Tarif upah, subkon dan transport. Pilih tarifnya di baris Upah, Subkon atau Transport estimasi supaya harga tidak diketik ulang."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportRates(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {canEdit && editing !== 'new' ? (
              <Button variant="primary" onClick={() => setEditing('new')}>
                <Plus aria-hidden="true" />
                Tambah tarif
              </Button>
            ) : null}
          </>
        }
      />
      <EstimateTabs />

      {unpriced > 0 ? (
        <p className="mb-4 rounded-lg border border-warn/20 bg-warn-bg px-4 py-3 text-sm text-warn">
          {unpriced} tarif aktif belum ada harganya. Isi sesuai upah tukang dan harga subkon
          langgananmu.
        </p>
      ) : null}

      {editing === 'new' ? (
        <Card className="mb-5">
          <CardHeader>
            <CardTitle>Tarif baru</CardTitle>
          </CardHeader>
          <RateForm onDone={() => setEditing(null)} />
        </Card>
      ) : null}

      {inactive > 0 ? (
        <label className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          Tampilkan nonaktif ({inactive})
        </label>
      ) : null}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead className="hidden sm:table-header-group">
              <tr>
                <th scope="col" className={th}>
                  Tarif
                </th>
                <th scope="col" className={th}>
                  Dihitung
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
              {rows.map((r, i) => (
                <Fragment key={r.id}>
                  {rows[i - 1]?.section !== r.section ? (
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={4}
                        className="border-b border-divider bg-subtle/70 px-5 py-2 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                      >
                        {costSectionLabel[r.section]}
                      </th>
                    </tr>
                  ) : null}
                  {editing === r.id ? (
                    <tr>
                      <td colSpan={4} className="border-b border-divider bg-subtle/60 p-0">
                        <RateForm rate={r} onDone={() => setEditing(null)} />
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
                          {r.name}
                          {r.active ? null : <Badge>Nonaktif</Badge>}
                        </div>
                        {r.notes ? <div className="text-xs text-faint">{r.notes}</div> : null}
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-1 border-0 p-0 text-xs text-muted-foreground sm:border-b sm:px-4 sm:py-2 sm:text-sm',
                        )}
                      >
                        {r.basis === 'per_kg' ? lineBasisLabel.per_kg : `Per ${r.unit}`}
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
                              aria-label={`Harga ${r.name}`}
                              inputMode="decimal"
                              className={cn(
                                'h-8 w-32 text-right tabular-nums',
                                isEqual(r.price, 0) && prices[r.id] === undefined
                                  ? 'border-warn/50'
                                  : '',
                              )}
                              aria-invalid={
                                prices[r.id] !== undefined &&
                                parseDecimalInput(prices[r.id] ?? '') === null
                              }
                              value={prices[r.id] ?? formatDecimalInput(r.price)}
                              onChange={(e) => setPrices((p) => ({ ...p, [r.id]: e.target.value }))}
                              onBlur={(e) => {
                                const parsed = parseDecimalInput(e.target.value)
                                if (parsed !== null) {
                                  setPrices((p) => ({ ...p, [r.id]: formatDecimalInput(parsed) }))
                                }
                              }}
                            />
                          ) : (
                            <span className="tabular-nums">{formatDecimalInput(r.price)}</span>
                          )}
                          <span className="w-16 text-xs text-faint">/{rateUnit(r)}</span>
                        </div>
                      </td>
                      <td className={cn(td, 'hidden w-12 sm:table-cell')}>
                        {canEdit ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Ubah ${r.name}`}
                            title="Ubah"
                            onClick={() => setEditing(r.id)}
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

const blank: ServiceRateInput = {
  section: 'labor',
  name: '',
  basis: 'unit',
  unit: 'm²',
  price: '0',
  notes: '',
  active: true,
}

function RateForm({ rate, onDone }: { rate?: ServiceRate; onDone: () => void }) {
  const queryClient = useQueryClient()
  const form = useForm<ServiceRateInput, unknown, ServiceRateData>({
    resolver: zodResolver(serviceRateInput),
    defaultValues: rate
      ? {
          section: rate.section,
          name: rate.name,
          basis: rate.basis,
          unit: rate.unit,
          price: formatDecimalInput(rate.price),
          notes: rate.notes ?? '',
          active: rate.active,
        }
      : blank,
  })
  const { errors } = form.formState
  const basis = useWatch({ control: form.control, name: 'basis' }) as RateBasis
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: serviceRatesQuery.queryKey })
    onDone()
  }
  const save = useMutation({
    mutationFn: async (json: ServiceRateData) =>
      rate
        ? (
            await ok(client.api['service-rates'][':id'].$put({ param: { id: rate.id }, json }))
          ).json()
        : (await ok(client.api['service-rates'].$post({ json }))).json(),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async (id: string) =>
      ok(client.api['service-rates'][':id'].$delete({ param: { id } })),
    onSuccess: done,
  })
  const id = (field: string) => `rate-${rate?.id ?? 'new'}-${field}`

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((data) => save.mutate(data))}
      className="grid gap-4 p-5 sm:grid-cols-4"
    >
      <Field id={id('section')} label="Bagian">
        <Select id={id('section')} {...form.register('section')}>
          {rateSections.map((s) => (
            <option key={s} value={s}>
              {costSectionLabel[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={id('name')} label="Nama" error={errors.name?.message} className="sm:col-span-3">
        <Input
          id={id('name')}
          placeholder="Misal: Upah las per titik"
          aria-invalid={!!errors.name}
          {...form.register('name')}
        />
      </Field>
      <Field id={id('basis')} label="Dihitung">
        <Select
          id={id('basis')}
          {...form.register('basis', {
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
              if (e.target.value === 'per_kg') form.setValue('unit', 'kg')
            },
          })}
        >
          {rateBases.map((b) => (
            <option key={b} value={b}>
              {lineBasisLabel[b]}
            </option>
          ))}
        </Select>
      </Field>
      {basis === 'unit' ? (
        <Field id={id('unit')} label="Satuan" error={errors.unit?.message}>
          <Input
            id={id('unit')}
            list="rate-units"
            aria-invalid={!!errors.unit}
            {...form.register('unit')}
          />
          <datalist id="rate-units">
            {['m²', 'm', 'titik', 'HOK', 'hari', 'jam', 'rit', 'set', 'ls', 'unit'].map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </Field>
      ) : null}
      <Field id={id('price')} label="Harga" error={errors.price?.message}>
        <Input
          id={id('price')}
          inputMode="decimal"
          className="text-right tabular-nums"
          aria-invalid={!!errors.price}
          {...form.register('price', {
            onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
              const parsed = parseDecimalInput(e.target.value)
              if (parsed !== null) form.setValue('price', formatDecimalInput(parsed))
            },
          })}
        />
      </Field>
      <Field id={id('notes')} label="Catatan" className={basis === 'unit' ? '' : 'sm:col-span-2'}>
        <Input id={id('notes')} placeholder="Opsional" {...form.register('notes')} />
      </Field>
      {rate ? (
        <label className="flex items-center gap-2 text-sm sm:col-span-4">
          <input type="checkbox" className="size-4 accent-primary" {...form.register('active')} />
          Aktif (muncul di pilihan tarif estimasi)
        </label>
      ) : null}
      {save.error || remove.error ? (
        <p role="alert" className="text-sm text-err sm:col-span-4">
          {save.error?.message ?? remove.error?.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-4">
        {rate && !rate.code ? (
          <Button
            variant="ghost"
            className="mr-auto text-err hover:text-err"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Hapus tarif ${rate.name}?`)) remove.mutate(rate.id)
            }}
          >
            <Trash2 aria-hidden="true" />
            Hapus
          </Button>
        ) : null}
        <Button onClick={onDone}>Batal</Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : rate ? 'Simpan' : 'Tambah tarif'}
        </Button>
      </div>
    </form>
  )
}

function exportRates(rows: ServiceRate[]) {
  return downloadXlsx(
    'Tarif upah dan jasa.xlsx',
    [
      { header: 'Bagian', width: 14 },
      { header: 'Nama', width: 32 },
      { header: 'Dihitung', width: 20 },
      { header: 'Harga', width: 14, format: '#,##0' },
      { header: 'Per', width: 10 },
      { header: 'Catatan', width: 30 },
      { header: 'Aktif', width: 8 },
    ],
    rows.map((r) => [
      costSectionLabel[r.section],
      r.name,
      lineBasisLabel[r.basis],
      Number(r.price),
      r.unit,
      r.notes,
      r.active ? 'Ya' : 'Tidak',
    ]),
  )
}
