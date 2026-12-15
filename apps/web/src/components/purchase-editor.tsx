import { formatDecimalInput, formatRupiah, parseDecimalInput } from '@fabrikasi/core/money'
import { purchaseLineAmount, purchaseTotals } from '@fabrikasi/core/purchasing'
import { type PurchaseData, type PurchaseInput, purchaseInput } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { type FieldPath, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { materialsQuery } from '@/lib/estimates'
import { useCan } from '@/lib/me'
import { projectsQuery } from '@/lib/projects'
import { emptyPurchaseLine } from '@/lib/purchases'
import { vendorOptionsQuery } from '@/lib/vendors'

type Material = {
  id: string
  name: string
  spec: string | null
  form: 'length' | 'sheet' | 'unit'
  weightPerUnit: string | null
  stockLength: string | null
  sheetWidth: string | null
  sheetLength: string | null
  unit: string
  priceBasis: 'kg' | 'stock' | 'unit'
  price: string | null
  active: boolean
}

const purchaseUnits = ['btg', 'lbr', 'kg', 'pcs', 'set', 'roll', 'tabung', 'dus', 'm', 'ls']

/** Fills a PO line from the material catalog: bars and sheets per piece, priced per kg when the catalog is. */
function lineFromMaterial(m: Material): PurchaseInput['items'][number] {
  const stockWeight =
    m.form === 'length' && m.weightPerUnit && m.stockLength
      ? Number(m.weightPerUnit) * Number(m.stockLength)
      : m.form === 'sheet' && m.weightPerUnit && m.sheetWidth && m.sheetLength
        ? Number(m.weightPerUnit) * Number(m.sheetWidth) * Number(m.sheetLength)
        : null
  const piece = m.form === 'length' ? 'btg' : m.form === 'sheet' ? 'lbr' : m.unit
  const perKg = m.priceBasis === 'kg' && m.form !== 'unit' && stockWeight
  return {
    materialId: m.id,
    description: [m.name, m.spec].filter(Boolean).join(' '),
    basis: perKg ? 'kg' : 'unit',
    qty: '1',
    unit: piece,
    weightPerUnit: stockWeight ? formatDecimalInput(stockWeight.toFixed(2)) : '',
    unitPrice: m.price ? formatDecimalInput(m.price) : '0',
  }
}

/** Typed text ("1.250,5") as a plain decimal, 0 when it isn't a number yet. */
const plain = (value: string | number | null | undefined) => parseDecimalInput(value ?? '') ?? '0'

export function PurchaseEditor({
  defaultValues,
  currentVendor,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancel,
}: {
  defaultValues: PurchaseInput
  /** The vendor already on the PO, kept in the list even when inactive. */
  currentVendor?: { id: string; name: string } | null
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: PurchaseData) => void
  cancel: ReactNode
}) {
  const can = useCan()
  const vendors = useQuery(vendorOptionsQuery)
  const projects = useQuery(projectsQuery('active'))
  const materials = useQuery({ ...materialsQuery, enabled: can('costing.view') })
  const form = useForm<PurchaseInput, unknown, PurchaseData>({
    resolver: zodResolver(purchaseInput),
    defaultValues,
  })
  const { errors } = form.formState
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'items' })
  const items = useWatch({ control: form.control, name: 'items' }) ?? []
  const taxRate = useWatch({ control: form.control, name: 'taxRate' })

  const priced = items.map((i) => ({
    basis: i?.basis ?? 'unit',
    qty: plain(i?.qty),
    weightPerUnit: plain(i?.weightPerUnit),
    unitPrice: plain(i?.unitPrice),
  }))
  const totals = purchaseTotals(priced, plain(taxRate))

  const decimal = (name: FieldPath<PurchaseInput>) =>
    form.register(name, {
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(e.target.value)
        if (parsed !== null) form.setValue(name, formatDecimalInput(parsed))
      },
    })

  const vendorChoices = (vendors.data ?? []).filter((v) => v.active || v.id === currentVendor?.id)
  const catalog = ((materials.data ?? []) as Material[]).filter((m) => m.active)

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 gap-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Pesanan</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field
            id="vendorId"
            label="Vendor"
            error={errors.vendorId?.message}
            hint={
              vendors.data && vendorChoices.length === 0
                ? 'Belum ada vendor aktif. Tambahkan dulu di menu Vendor.'
                : undefined
            }
          >
            <Select id="vendorId" aria-invalid={!!errors.vendorId} {...form.register('vendorId')}>
              <option value="">Pilih vendor…</option>
              {vendorChoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.supplies ? ` · ${v.supplies}` : ''}
                </option>
              ))}
              {currentVendor && !vendorChoices.some((v) => v.id === currentVendor.id) ? (
                <option value={currentVendor.id}>{currentVendor.name}</option>
              ) : null}
            </Select>
          </Field>
          <Field
            id="projectId"
            label="Untuk proyek"
            hint="Pembayaran PO masuk ke biaya material proyek ini."
          >
            <Select
              id="projectId"
              {...form.register('projectId', { setValueAs: (v: string) => v || null })}
            >
              <option value="">Tanpa proyek (stok gudang)</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.number} · {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="issueDate" label="Tanggal PO" error={errors.issueDate?.message}>
            <Input
              id="issueDate"
              type="date"
              aria-invalid={!!errors.issueDate}
              {...form.register('issueDate')}
            />
          </Field>
          <Field
            id="expectedDate"
            label="Dikirim paling lambat"
            error={errors.expectedDate?.message}
          >
            <Input id="expectedDate" type="date" {...form.register('expectedDate')} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Barang</CardTitle>
        </CardHeader>
        <ol className="divide-y divide-divider">
          {fields.map((field, i) => {
            const e = errors.items?.[i]
            const perKg = items[i]?.basis === 'kg'
            const line = priced[i]
            return (
              <li key={field.id} className="grid gap-3 px-5 py-4">
                <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3">
                  <span className="pt-2 text-sm text-faint tabular-nums">{i + 1}</span>
                  <div className="grid gap-1">
                    <Input
                      aria-label={`Nama barang ${i + 1}`}
                      placeholder='Pipa SUS 304 1,5" x 1,2 mm'
                      aria-invalid={!!e?.description}
                      {...form.register(`items.${i}.description`)}
                    />
                    <FieldError>{e?.description?.message}</FieldError>
                  </div>
                  <Button
                    variant="danger"
                    size="icon"
                    aria-label={`Hapus barang ${i + 1}`}
                    disabled={fields.length === 1}
                    onClick={() => remove(i)}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:ml-[2.25rem] sm:grid-cols-[8.5rem_5.5rem_5rem_6.5rem_8.5rem_minmax(0,1fr)] sm:items-start">
                  <Select
                    aria-label={`Harga barang ${i + 1} dihitung`}
                    {...form.register(`items.${i}.basis`)}
                  >
                    <option value="unit">Per satuan</option>
                    <option value="kg">Per kg</option>
                  </Select>
                  <div className="grid gap-1">
                    <Input
                      aria-label={`Qty barang ${i + 1}`}
                      inputMode="decimal"
                      className="text-right tabular-nums"
                      aria-invalid={!!e?.qty}
                      {...decimal(`items.${i}.qty`)}
                    />
                    <FieldError>{e?.qty?.message}</FieldError>
                  </div>
                  <Input
                    aria-label={`Satuan barang ${i + 1}`}
                    list="purchase-units"
                    aria-invalid={!!e?.unit}
                    {...form.register(`items.${i}.unit`)}
                  />
                  {perKg ? (
                    <div className="grid gap-1">
                      <div className="relative">
                        <Input
                          aria-label={`Berat per satuan barang ${i + 1}`}
                          inputMode="decimal"
                          className="pr-8 text-right tabular-nums"
                          aria-invalid={!!e?.weightPerUnit}
                          {...decimal(`items.${i}.weightPerUnit`)}
                        />
                        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-faint">
                          kg
                        </span>
                      </div>
                      <FieldError>{e?.weightPerUnit?.message}</FieldError>
                    </div>
                  ) : (
                    <span className="hidden sm:block" />
                  )}
                  <div className="grid gap-1">
                    <Input
                      aria-label={
                        perKg ? `Harga per kg barang ${i + 1}` : `Harga satuan barang ${i + 1}`
                      }
                      inputMode="decimal"
                      className="text-right tabular-nums"
                      aria-invalid={!!e?.unitPrice}
                      {...decimal(`items.${i}.unitPrice`)}
                    />
                    <span className="text-xs text-faint">
                      {perKg ? 'Rp per kg' : `Rp per ${items[i]?.unit || 'satuan'}`}
                    </span>
                  </div>
                  <div className="col-span-2 self-center text-right text-sm font-medium tabular-nums sm:col-span-1">
                    {line ? formatRupiah(purchaseLineAmount(line)) : null}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
        <datalist id="purchase-units">
          {purchaseUnits.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        {typeof errors.items?.message === 'string' ? (
          <p className="px-5 pb-3 text-[13px] text-err">{errors.items.message}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 border-t border-divider px-5 py-3">
          {catalog.length > 0 ? (
            <Select
              aria-label="Tambah dari katalog material"
              className="w-auto max-w-full"
              value=""
              onChange={(e) => {
                const m = catalog.find((x) => x.id === e.target.value)
                if (m) append(lineFromMaterial(m))
              }}
            >
              <option value="">+ Tambah dari katalog material…</option>
              {catalog.map((m) => (
                <option key={m.id} value={m.id}>
                  {[m.name, m.spec].filter(Boolean).join(' ')}
                </option>
              ))}
            </Select>
          ) : null}
          <Button size="sm" onClick={() => append(emptyPurchaseLine())}>
            <Plus aria-hidden="true" />
            Tambah barang
          </Button>
        </div>
        <dl className="grid gap-1.5 border-t border-divider px-5 py-4 text-sm sm:ml-auto sm:w-80">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="tabular-nums">{formatRupiah(totals.subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <label htmlFor="taxRate">PPN</label>
              <span className="relative">
                <Input
                  id="taxRate"
                  inputMode="decimal"
                  className="h-8 w-16 pr-6 text-right tabular-nums"
                  aria-invalid={!!errors.taxRate}
                  {...decimal('taxRate')}
                />
                <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-faint">
                  %
                </span>
              </span>
            </dt>
            <dd className="tabular-nums">{formatRupiah(totals.tax)}</dd>
          </div>
          <FieldError>{errors.taxRate?.message}</FieldError>
          <div className="flex justify-between gap-4 border-t border-divider pt-2 font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatRupiah(totals.total)}</dd>
          </div>
        </dl>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ketentuan & catatan</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field
            id="terms"
            label="Ketentuan"
            hint="Satu ketentuan per baris, dicetak sebagai poin."
          >
            <Textarea id="terms" rows={4} {...form.register('terms')} />
          </Field>
          <Field id="notes" label="Catatan" hint="Ikut dicetak di PO.">
            <Textarea id="notes" rows={4} {...form.register('notes')} />
          </Field>
        </div>
      </Card>

      <div className="flex flex-wrap justify-end gap-2">
        {cancel}
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Menyimpan…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
