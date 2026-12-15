import { formatDecimalInput, formatQty, parseDecimalInput } from '@fabrikasi/core/money'
import {
  type DeliveryOrderData,
  type DeliveryOrderInput,
  deliveryOrderInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { type FieldPath, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import type { DeliveryProgress } from '@/lib/handovers'
import { commonUnits } from '@/lib/quotes'

export type DeliveryContext = {
  project: { id: string; number: string; name: string }
  customer: { name: string }
}

const emptyLine = () => ({ quoteItemId: null, description: '', qty: '1', unit: 'unit', notes: '' })

/**
 * Surat jalan form. `available` is what's left to send on each quote line,
 * not counting this surat jalan, so the hints and the add menu stay right.
 */
export function DeliveryEditor({
  defaultValues,
  context,
  available,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancel,
}: {
  defaultValues: DeliveryOrderInput
  context: DeliveryContext
  available: DeliveryProgress
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: DeliveryOrderData) => void
  cancel: ReactNode
}) {
  const form = useForm<DeliveryOrderInput, unknown, DeliveryOrderData>({
    resolver: zodResolver(deliveryOrderInput),
    defaultValues,
  })
  const { errors } = form.formState
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'items' })
  const items = useWatch({ control: form.control, name: 'items' })
  const used = new Set((items ?? []).map((i) => i?.quoteItemId).filter(Boolean))
  const addable = available.filter(
    (line) => !used.has(line.quoteItemId) && Number(line.remaining) > 0,
  )

  const decimal = (name: FieldPath<DeliveryOrderInput>) =>
    form.register(name, {
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(e.target.value)
        if (parsed !== null) form.setValue(name, formatDecimalInput(parsed))
      },
    })

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 gap-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
          {error}
        </p>
      ) : null}

      <p className="rounded-lg bg-subtle px-4 py-3 text-sm text-muted-foreground">
        Untuk proyek{' '}
        <Link
          to="/proyek/$id"
          params={{ id: context.project.id }}
          className="font-medium text-accent-foreground hover:underline"
        >
          {context.project.number} · {context.project.name}
        </Link>
        , pelanggan <strong className="font-medium text-foreground">{context.customer.name}</strong>
        .
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Pengiriman</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field id="date" label="Tanggal kirim" error={errors.date?.message}>
            <Input id="date" type="date" aria-invalid={!!errors.date} {...form.register('date')} />
          </Field>
          <Field id="vehicle" label="Kendaraan" hint="Jenis dan nomor polisi">
            <Input id="vehicle" placeholder="Colt diesel B 9123 KX" {...form.register('vehicle')} />
          </Field>
          <Field
            id="shipTo"
            label="Alamat kirim"
            error={errors.shipTo?.message}
            className="sm:col-span-2"
          >
            <Textarea
              id="shipTo"
              rows={2}
              aria-invalid={!!errors.shipTo}
              {...form.register('shipTo')}
            />
          </Field>
          <Field id="recipientName" label="Penerima">
            <Input
              id="recipientName"
              placeholder="Pak Hendra, site manager"
              {...form.register('recipientName')}
            />
          </Field>
          <Field id="recipientPhone" label="No. HP penerima">
            <Input
              id="recipientPhone"
              inputMode="tel"
              placeholder="0812…"
              {...form.register('recipientPhone')}
            />
          </Field>
          <Field id="driverName" label="Sopir">
            <Input id="driverName" {...form.register('driverName')} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Barang dikirim</CardTitle>
        </CardHeader>
        <ol className="divide-y divide-divider">
          {fields.map((field, i) => {
            const e = errors.items?.[i]
            const quoteItemId = items?.[i]?.quoteItemId
            const line = quoteItemId ? available.find((a) => a.quoteItemId === quoteItemId) : null
            return (
              <li
                key={field.id}
                className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 px-5 py-4 sm:grid-cols-[2rem_minmax(0,1fr)_6rem_6rem_minmax(0,12rem)_auto] sm:items-start"
              >
                <span className="hidden pt-2 text-sm text-faint tabular-nums sm:block">
                  {i + 1}
                </span>
                <div className="grid gap-1">
                  <Input
                    aria-label={`Uraian barang ${i + 1}`}
                    placeholder="Nama barang atau pekerjaan"
                    aria-invalid={!!e?.description}
                    {...form.register(`items.${i}.description`)}
                  />
                  {line ? (
                    <p className="text-xs text-faint">
                      Dari penawaran · dipesan {formatQty(line.ordered)} {line.unit}, sisa{' '}
                      {formatQty(line.remaining)} {line.unit}
                    </p>
                  ) : null}
                  <FieldError>{e?.description?.message}</FieldError>
                </div>
                <Button
                  variant="danger"
                  size="icon"
                  className="sm:order-last"
                  aria-label={`Hapus barang ${i + 1}`}
                  disabled={fields.length === 1}
                  onClick={() => remove(i)}
                >
                  <Trash2 />
                </Button>
                <div className="col-span-2 grid grid-cols-[6rem_6rem_minmax(0,1fr)] gap-3 sm:col-span-3 sm:grid-cols-subgrid">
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
                    list="delivery-units"
                    aria-invalid={!!e?.unit}
                    {...form.register(`items.${i}.unit`)}
                  />
                  <Input
                    aria-label={`Keterangan barang ${i + 1}`}
                    placeholder="Keterangan"
                    {...form.register(`items.${i}.notes`)}
                  />
                </div>
              </li>
            )
          })}
        </ol>
        <datalist id="delivery-units">
          {commonUnits.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        {typeof errors.items?.message === 'string' ? (
          <p className="px-5 pb-3 text-[13px] text-err">{errors.items.message}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 border-t border-divider px-5 py-3">
          {addable.length > 0 ? (
            <Select
              aria-label="Tambah dari penawaran"
              className="w-auto max-w-full"
              value=""
              onChange={(e) => {
                const line = available.find((a) => a.quoteItemId === e.target.value)
                if (!line) return
                append({
                  quoteItemId: line.quoteItemId,
                  description: line.description,
                  qty: formatDecimalInput(line.remaining),
                  unit: line.unit,
                  notes: '',
                })
              }}
            >
              <option value="">+ Tambah dari penawaran…</option>
              {addable.map((line) => (
                <option key={line.quoteItemId} value={line.quoteItemId}>
                  {line.description} (sisa {formatQty(line.remaining)} {line.unit})
                </option>
              ))}
            </Select>
          ) : null}
          <Button size="sm" onClick={() => append(emptyLine())}>
            <Plus aria-hidden="true" />
            Tambah barang lain
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Catatan</CardTitle>
        </CardHeader>
        <div className="grid gap-1.5 p-5">
          <Textarea id="notes" aria-label="Catatan" rows={2} {...form.register('notes')} />
          <p className="text-xs text-faint">
            Dicetak di surat jalan, misalnya "Barang mudah pecah".
          </p>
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
