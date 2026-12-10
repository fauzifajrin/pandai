import {
  assetCategories,
  assetCategoryLabel,
  assetStatuses,
  assetStatusLabel,
  meterLabel,
} from '@fabrikasi/core/asset-meta'
import { formatDecimalInput, parseDecimalInput } from '@fabrikasi/core/money'
import { type AssetData, type AssetInput, assetInput } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { type FieldPath, useForm } from 'react-hook-form'
import { ImageUpload } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import type { AssetDetail } from '@/lib/assets'

export const emptyAsset: AssetInput = {
  code: '',
  name: '',
  category: 'welding',
  brand: '',
  serialNumber: '',
  plateNumber: '',
  status: 'active',
  purchasedOn: '',
  purchasePrice: '',
  meterUnit: '',
  meterReading: '',
  location: 'Workshop',
  photoFileId: null,
  notes: '',
}

/** The edit form's starting values from a saved asset. */
export const assetFormValues = (a: AssetDetail): AssetInput => ({
  code: a.code ?? '',
  name: a.name,
  category: a.category,
  brand: a.brand ?? '',
  serialNumber: a.serialNumber ?? '',
  plateNumber: a.plateNumber ?? '',
  status: a.status,
  purchasedOn: a.purchasedOn ?? '',
  purchasePrice: a.purchasePrice ? formatDecimalInput(a.purchasePrice) : '',
  meterUnit: a.meterUnit ?? '',
  meterReading: a.meterReading ? formatDecimalInput(a.meterReading) : '',
  location: a.location ?? '',
  photoFileId: a.photoFileId,
  notes: a.notes ?? '',
})

/** What an asset is, where it's kept, and whether it runs on km or hours. */
export function AssetForm({
  defaultValues,
  isNew,
  showValue,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  defaultValues: AssetInput
  isNew: boolean
  /** Purchase price is shown only to people who see the money. */
  showValue: boolean
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: AssetData) => void
  onCancel: () => void
}) {
  const form = useForm<AssetInput, unknown, AssetData>({
    resolver: zodResolver(assetInput),
    defaultValues,
  })
  const { errors } = form.formState
  const category = form.watch('category')
  const meterUnit = form.watch('meterUnit')
  const decimal = (name: FieldPath<AssetInput>) =>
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
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <Field id="assetName" label="Nama aset" error={errors.name?.message}>
          <Input
            id="assetName"
            placeholder="Mesin las MIG 250A"
            aria-invalid={!!errors.name}
            {...form.register('name')}
          />
        </Field>
        <Field
          id="assetCode"
          label="Kode"
          hint="Opsional, mis. LAS-01"
          error={errors.code?.message}
        >
          <Input id="assetCode" placeholder="LAS-01" {...form.register('code')} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="assetCategory" label="Kategori" error={errors.category?.message}>
          <Select id="assetCategory" {...form.register('category')}>
            {assetCategories.map((c) => (
              <option key={c} value={c}>
                {assetCategoryLabel[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="assetStatus" label="Kondisi">
          <Select id="assetStatus" {...form.register('status')}>
            {assetStatuses.map((s) => (
              <option key={s} value={s}>
                {assetStatusLabel[s]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="assetBrand" label="Merk / tipe">
          <Input id="assetBrand" placeholder="Lakoni Falcon 200" {...form.register('brand')} />
        </Field>
        <Field id="assetSerial" label={category === 'vehicle' ? 'No. rangka' : 'No. seri'}>
          <Input id="assetSerial" {...form.register('serialNumber')} />
        </Field>
        {category === 'vehicle' ? (
          <Field id="assetPlate" label="No. polisi">
            <Input id="assetPlate" placeholder="T 1234 AB" {...form.register('plateNumber')} />
          </Field>
        ) : (
          <Field id="assetLocation" label="Disimpan di" hint="Workshop, gudang, atau nama orang">
            <Input id="assetLocation" {...form.register('location')} />
          </Field>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {category === 'vehicle' ? (
          <Field id="assetLocation" label="Biasanya di" hint="Parkir di mana, atau dipegang siapa">
            <Input id="assetLocation" {...form.register('location')} />
          </Field>
        ) : null}
        <Field
          id="assetMeterUnit"
          label="Hitung pemakaian"
          hint="Untuk jadwal servis per km atau jam kerja"
        >
          <Select id="assetMeterUnit" {...form.register('meterUnit')}>
            <option value="">Tidak pakai</option>
            <option value="km">Kilometer (odometer)</option>
            <option value="hours">Jam kerja (hour meter)</option>
          </Select>
        </Field>
        {meterUnit ? (
          <Field
            id="assetMeter"
            label={meterLabel[meterUnit]}
            hint="Angka terakhir"
            error={errors.meterReading?.message}
          >
            <Input
              id="assetMeter"
              inputMode="decimal"
              className="text-right tabular-nums"
              {...decimal('meterReading')}
            />
          </Field>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="assetBought" label="Tanggal beli" error={errors.purchasedOn?.message}>
          <Input id="assetBought" type="date" {...form.register('purchasedOn')} />
        </Field>
        {showValue ? (
          <Field id="assetPrice" label="Harga beli (Rp)" error={errors.purchasePrice?.message}>
            <Input
              id="assetPrice"
              inputMode="decimal"
              className="text-right tabular-nums"
              {...decimal('purchasePrice')}
            />
          </Field>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
        <ImageUpload
          kind="attachment"
          cover
          label="Foto"
          value={form.watch('photoFileId') ?? null}
          onChange={(id) => form.setValue('photoFileId', id, { shouldDirty: true })}
        />
        <Field id="assetNotes" label="Catatan">
          <Textarea id="assetNotes" rows={3} {...form.register('notes')} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Menyimpan…' : isNew ? 'Simpan aset' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
