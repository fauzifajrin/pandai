import { formatDecimalInput, parseDecimalInput } from '@fabrikasi/core/money'
import {
  type StockItemCreateData,
  type StockItemCreateInput,
  stockItemCreateInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { type FieldPath, useForm } from 'react-hook-form'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'

export const emptyStockItem: StockItemCreateInput = {
  name: '',
  unit: 'btg',
  minQty: '',
  location: '',
  notes: '',
  active: true,
  openingQty: '',
  openingCost: '',
}

const stockUnits = ['btg', 'lbr', 'kg', 'pcs', 'dus', 'roll', 'tabung', 'set', 'm', 'liter']

/** Name, unit and where it's kept; a new item also takes what's already on the shelf. */
export function StockItemForm({
  defaultValues,
  isNew,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  defaultValues: StockItemCreateInput
  isNew: boolean
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: StockItemCreateData) => void
  onCancel: () => void
}) {
  const form = useForm<StockItemCreateInput, unknown, StockItemCreateData>({
    resolver: zodResolver(stockItemCreateInput),
    defaultValues,
  })
  const { errors } = form.formState
  const decimal = (name: FieldPath<StockItemCreateInput>) =>
    form.register(name, {
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(e.target.value)
        if (parsed !== null) form.setValue(name, formatDecimalInput(parsed))
      },
    })

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 p-5">
      {error ? (
        <p role="alert" className="rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_10rem]">
        <Field id="stockName" label="Nama barang" error={errors.name?.message}>
          <Input
            id="stockName"
            placeholder="Plat bordes 3 mm 4' x 8'"
            aria-invalid={!!errors.name}
            {...form.register('name')}
          />
        </Field>
        <Field id="stockUnit" label="Satuan" error={errors.unit?.message}>
          <Input
            id="stockUnit"
            list="stock-units"
            aria-invalid={!!errors.unit}
            {...form.register('unit')}
          />
        </Field>
        <Field
          id="stockMinQty"
          label="Stok minimum"
          hint="Diberi tanda kalau sisa segini"
          error={errors.minQty?.message}
        >
          <Input
            id="stockMinQty"
            inputMode="decimal"
            className="text-right tabular-nums"
            {...decimal('minQty')}
          />
        </Field>
      </div>
      <datalist id="stock-units">
        {stockUnits.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      {isNew ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="openingQty"
            label="Stok sekarang"
            hint="Yang ada di gudang hari ini"
            error={errors.openingQty?.message}
          >
            <Input
              id="openingQty"
              inputMode="decimal"
              className="text-right tabular-nums"
              {...decimal('openingQty')}
            />
          </Field>
          <Field
            id="openingCost"
            label="Harga per satuan (Rp)"
            hint="Untuk menghitung nilai stok dan biaya proyek"
            error={errors.openingCost?.message}
          >
            <Input
              id="openingCost"
              inputMode="decimal"
              className="text-right tabular-nums"
              {...decimal('openingCost')}
            />
          </Field>
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="stockLocation" label="Lokasi" hint="Rak, area, atau gudang">
          <Input id="stockLocation" placeholder="Rak A" {...form.register('location')} />
        </Field>
        <Field id="stockNotes" label="Catatan">
          <Textarea id="stockNotes" rows={1} {...form.register('notes')} />
        </Field>
      </div>
      {isNew ? null : (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" {...form.register('active')} />
          Aktif (muncul di daftar stok)
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Menyimpan…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
