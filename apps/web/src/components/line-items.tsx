import {
  calculateTotals,
  formatDecimalInput,
  formatRupiah,
  parseDecimalInput,
} from '@fabrikasi/core/money'
import type { QuoteInput } from '@fabrikasi/core/schemas'
import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { type FieldPath, type UseFormReturn, useFieldArray, useWatch } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError } from '@/components/ui/label'
import { commonUnits } from '@/lib/quotes'
import { cn } from '@/lib/utils'

/** Any form with document lines (quote, invoice). */
export type LineItemsForm = { items: QuoteInput['items'] }

export const emptyItem = (): QuoteInput['items'][number] => ({
  description: '',
  details: '',
  qty: '1',
  unit: 'unit',
  unitPrice: '',
  discount: '',
})

export const num = (value: unknown) =>
  (typeof value === 'string' || typeof value === 'number' ? parseDecimalInput(value) : null) ?? '0'

/** The lines as numbers for `calculateTotals`. */
export const lineNumbers = (items: QuoteInput['items'] | undefined) =>
  (items ?? []).map((item) => ({
    qty: num(item?.qty),
    unitPrice: num(item?.unitPrice),
    discount: num(item?.discount),
  }))

const th =
  'border-b border-divider px-2 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-2 py-2.5 align-top first:pl-5 last:pr-5'
// On a phone each line is a card: no sideways scrolling to reach a field or its delete.
const row =
  'max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:border-b max-sm:border-divider max-sm:px-4 max-sm:py-4 max-sm:[&>td]:border-0 max-sm:[&>td]:p-0'
const caption = 'mb-1 block text-xs font-medium text-muted-foreground sm:hidden'

/**
 * Editable lines of a document, in a card whose footer (`children`) holds the
 * tax choice and totals. Pass the form cast to `UseFormReturn<LineItemsForm>`.
 */
export function LineItemsCard({
  form,
  children,
}: {
  form: UseFormReturn<LineItemsForm>
  children?: ReactNode
}) {
  const { errors } = form.formState
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'items' })
  const items = useWatch({ control: form.control, name: 'items' })

  /** Reformats a typed number on blur: "1250000" → "1.250.000". */
  const decimal = (name: FieldPath<LineItemsForm>) =>
    form.register(name, {
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(e.target.value)
        if (parsed !== null) form.setValue(name, formatDecimalInput(parsed))
      },
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Item pekerjaan</CardTitle>
        <Button size="sm" onClick={() => append(emptyItem())}>
          <Plus aria-hidden="true" />
          Tambah item
        </Button>
      </CardHeader>
      <div className="sm:overflow-x-auto">
        <table className="w-full border-collapse text-sm sm:min-w-[880px]">
          <thead className="max-sm:hidden">
            <tr>
              <th className={cn(th, 'w-10')}>No</th>
              <th className={th}>Deskripsi</th>
              <th className={cn(th, 'w-24 text-right')}>Qty</th>
              <th className={cn(th, 'w-24')}>Satuan</th>
              <th className={cn(th, 'w-36 text-right')}>Harga / unit</th>
              <th className={cn(th, 'w-32 text-right')}>Diskon</th>
              <th className={cn(th, 'w-36 text-right')}>Jumlah</th>
              <th className={cn(th, 'w-12')}>
                <span className="sr-only">Hapus</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field, i) => {
              const e = errors.items?.[i]
              const line = items?.[i]
              const amount = formatRupiah(
                calculateTotals(
                  [
                    {
                      qty: num(line?.qty),
                      unitPrice: num(line?.unitPrice),
                      discount: num(line?.discount),
                    },
                  ],
                  { mode: 'none', rate: 0 },
                ).subtotal,
              )
              return (
                <tr key={field.id} className={row}>
                  <td
                    className={cn(
                      td,
                      'pt-4 text-faint tabular-nums max-sm:self-center max-sm:pt-0! max-sm:pl-0! max-sm:font-medium max-sm:text-foreground',
                    )}
                  >
                    <span className="sm:hidden">Item </span>
                    {i + 1}
                  </td>
                  <td className={cn(td, 'max-sm:order-1 max-sm:col-span-2')}>
                    <Input
                      aria-label={`Deskripsi item ${i + 1}`}
                      placeholder="Pekerjaan atau material"
                      aria-invalid={!!e?.description}
                      {...form.register(`items.${i}.description`)}
                    />
                    <Textarea
                      aria-label={`Rincian item ${i + 1}`}
                      rows={1}
                      placeholder="Rincian / spesifikasi (opsional)"
                      className="mt-1.5 min-h-8 py-1.5 text-[13px]"
                      {...form.register(`items.${i}.details`)}
                    />
                    <FieldError>{e?.description?.message}</FieldError>
                  </td>
                  <td className={cn(td, 'max-sm:order-1')}>
                    <span className={caption} aria-hidden="true">
                      Qty
                    </span>
                    <Input
                      aria-label={`Qty item ${i + 1}`}
                      inputMode="decimal"
                      className="text-right tabular-nums"
                      aria-invalid={!!e?.qty}
                      {...decimal(`items.${i}.qty`)}
                    />
                    <FieldError>{e?.qty?.message}</FieldError>
                  </td>
                  <td className={cn(td, 'max-sm:order-1')}>
                    <span className={caption} aria-hidden="true">
                      Satuan
                    </span>
                    <Input
                      aria-label={`Satuan item ${i + 1}`}
                      list="quote-units"
                      aria-invalid={!!e?.unit}
                      {...form.register(`items.${i}.unit`)}
                    />
                  </td>
                  <td className={cn(td, 'max-sm:order-1')}>
                    <span className={caption} aria-hidden="true">
                      Harga / unit
                    </span>
                    <Input
                      aria-label={`Harga per unit item ${i + 1}`}
                      inputMode="decimal"
                      placeholder="0"
                      className="text-right tabular-nums"
                      aria-invalid={!!e?.unitPrice}
                      {...decimal(`items.${i}.unitPrice`)}
                    />
                    <FieldError>{e?.unitPrice?.message}</FieldError>
                  </td>
                  <td className={cn(td, 'max-sm:order-1')}>
                    <span className={caption} aria-hidden="true">
                      Diskon
                    </span>
                    <Input
                      aria-label={`Diskon item ${i + 1}`}
                      inputMode="decimal"
                      placeholder="0"
                      className="text-right tabular-nums"
                      aria-invalid={!!e?.discount}
                      {...decimal(`items.${i}.discount`)}
                    />
                    <FieldError>{e?.discount?.message}</FieldError>
                  </td>
                  <td
                    className={cn(
                      td,
                      'pt-4 text-right font-medium tabular-nums max-sm:order-1 max-sm:col-span-2 max-sm:flex max-sm:justify-between max-sm:border-t! max-sm:border-divider max-sm:pt-2.5!',
                    )}
                  >
                    <span className="text-muted-foreground sm:hidden">Jumlah</span>
                    {amount}
                  </td>
                  <td className={cn(td, 'pt-2 max-sm:justify-self-end')}>
                    <Button
                      variant="danger"
                      size="icon"
                      aria-label={`Hapus item ${i + 1}`}
                      disabled={fields.length === 1}
                      onClick={() => remove(i)}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <datalist id="quote-units">
          {commonUnits.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
      </div>
      {typeof errors.items?.message === 'string' ? (
        <p className="px-5 pt-3 text-[13px] text-err">{errors.items.message}</p>
      ) : null}

      {children}
    </Card>
  )
}
