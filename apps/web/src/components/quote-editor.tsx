import {
  calculateTotals,
  formatDecimalInput,
  formatRupiah,
  parseDecimalInput,
} from '@fabrikasi/core/money'
import { type QuoteData, type QuoteInput, quoteInput, taxModes } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Plus, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import { type FieldPath, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError, Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { customersQuery } from '@/lib/customers'
import { commonUnits, taxModeLabel } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const emptyItem = (): QuoteInput['items'][number] => ({
  description: '',
  details: '',
  qty: '1',
  unit: 'unit',
  unitPrice: '',
  discount: '',
})

const num = (value: unknown) =>
  (typeof value === 'string' || typeof value === 'number' ? parseDecimalInput(value) : null) ?? '0'

const th =
  'border-b border-divider px-2 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-2 py-2.5 align-top first:pl-5 last:pr-5'

export function QuoteEditor({
  defaultValues,
  taxRate,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancel,
}: {
  defaultValues: QuoteInput
  taxRate: string
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: QuoteData) => void
  cancel: React.ReactNode
}) {
  const { data: customers } = useSuspenseQuery(customersQuery)
  const form = useForm<QuoteInput, unknown, QuoteData>({
    resolver: zodResolver(quoteInput),
    defaultValues,
  })
  const { errors } = form.formState
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'items' })
  const items = useWatch({ control: form.control, name: 'items' })
  const taxMode = useWatch({ control: form.control, name: 'taxMode' })

  const totals = useMemo(
    () =>
      calculateTotals(
        (items ?? []).map((item) => ({
          qty: num(item?.qty),
          unitPrice: num(item?.unitPrice),
          discount: num(item?.discount),
        })),
        { mode: taxMode, rate: taxRate },
      ),
    [items, taxMode, taxRate],
  )

  /** Reformats a typed number on blur: "1250000" → "1.250.000". */
  const decimal = (name: FieldPath<QuoteInput>) =>
    form.register(name, {
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(e.target.value)
        if (parsed !== null) form.setValue(name, formatDecimalInput(parsed))
      },
    })

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid gap-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Detail penawaran</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <Label htmlFor="customerId">Pelanggan</Label>
            <Select
              id="customerId"
              aria-invalid={!!errors.customerId}
              {...form.register('customerId')}
            >
              <option value="">Pilih customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            {customers.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">
                Belum ada customer.{' '}
                <Link
                  to="/pelanggan"
                  className="font-medium text-accent-foreground hover:underline"
                >
                  Tambah dulu di Pelanggan
                </Link>
              </p>
            ) : null}
            <FieldError>{errors.customerId?.message}</FieldError>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="attention">Up. / kontak</Label>
            <Input
              id="attention"
              placeholder="Bpk. Hendra, Purchasing"
              {...form.register('attention')}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="subject">Perihal / pekerjaan</Label>
            <Input
              id="subject"
              placeholder="Handrail & tangga mezzanine gudang B"
              aria-invalid={!!errors.subject}
              {...form.register('subject')}
            />
            <FieldError>{errors.subject?.message}</FieldError>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="issueDate">Tanggal</Label>
            <Input
              id="issueDate"
              type="date"
              aria-invalid={!!errors.issueDate}
              {...form.register('issueDate')}
            />
            <FieldError>{errors.issueDate?.message}</FieldError>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="validUntil">Berlaku sampai</Label>
            <Input
              id="validUntil"
              type="date"
              aria-invalid={!!errors.validUntil}
              {...form.register('validUntil')}
            />
            <FieldError>{errors.validUntil?.message}</FieldError>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="paymentTerms">Termin pembayaran</Label>
            <Input
              id="paymentTerms"
              placeholder="DP 30% · 40% saat kirim · 30% setelah BAST"
              {...form.register('paymentTerms')}
            />
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Item pekerjaan</CardTitle>
          <Button size="sm" onClick={() => append(emptyItem())}>
            <Plus aria-hidden="true" />
            Tambah item
          </Button>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-sm">
            <thead>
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
                  <tr key={field.id}>
                    <td className={cn(td, 'pt-4 text-faint tabular-nums')}>{i + 1}</td>
                    <td className={td}>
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
                    <td className={td}>
                      <Input
                        aria-label={`Qty item ${i + 1}`}
                        inputMode="decimal"
                        className="text-right tabular-nums"
                        aria-invalid={!!e?.qty}
                        {...decimal(`items.${i}.qty`)}
                      />
                      <FieldError>{e?.qty?.message}</FieldError>
                    </td>
                    <td className={td}>
                      <Input
                        aria-label={`Satuan item ${i + 1}`}
                        list="quote-units"
                        aria-invalid={!!e?.unit}
                        {...form.register(`items.${i}.unit`)}
                      />
                    </td>
                    <td className={td}>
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
                    <td className={td}>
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
                    <td className={cn(td, 'pt-4 text-right font-medium tabular-nums')}>{amount}</td>
                    <td className={cn(td, 'pt-2')}>
                      <Button
                        variant="ghost"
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

        <div className="flex flex-wrap items-start justify-between gap-6 p-5">
          <div className="grid w-full max-w-[320px] gap-1.5">
            <Label htmlFor="taxMode">Pajak</Label>
            <Select id="taxMode" {...form.register('taxMode')}>
              {taxModes.map((mode) => (
                <option key={mode} value={mode}>
                  {taxModeLabel[mode]}
                </option>
              ))}
            </Select>
          </div>
          <TotalsTable totals={totals} taxMode={taxMode} taxRate={taxRate} />
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Syarat & catatan</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 lg:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <Label htmlFor="terms">Syarat & ketentuan</Label>
            <Textarea id="terms" rows={6} {...form.register('terms')} />
            <p className="text-xs text-faint">Dicetak di penawaran.</p>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="notes">Catatan internal</Label>
            <Textarea id="notes" rows={6} {...form.register('notes')} />
            <p className="text-xs text-faint">Hanya terlihat oleh tim, tidak dicetak.</p>
          </div>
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

export function TotalsTable({
  totals,
  taxMode,
  taxRate,
  subtotalLabel = 'Subtotal',
}: {
  totals: { subtotal: string; taxBase: string; tax: string; total: string }
  taxMode: (typeof taxModes)[number]
  taxRate: string
  subtotalLabel?: string
}) {
  const rate = formatDecimalInput(taxRate)
  return (
    <dl className="ml-auto grid w-full max-w-[360px] grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm tabular-nums">
      <dt className="text-muted-foreground">{subtotalLabel}</dt>
      <dd className="text-right">{formatRupiah(totals.subtotal)}</dd>
      {taxMode === 'ppn_dpp_nilai_lain' ? (
        <>
          <dt className="text-muted-foreground">DPP nilai lain (11/12)</dt>
          <dd className="text-right">{formatRupiah(totals.taxBase)}</dd>
        </>
      ) : null}
      {taxMode !== 'none' ? (
        <>
          <dt className="text-muted-foreground">PPN {rate}%</dt>
          <dd className="text-right">{formatRupiah(totals.tax)}</dd>
        </>
      ) : null}
      <dt className="border-t border-divider pt-2 font-semibold">Total</dt>
      <dd className="border-t border-divider pt-2 text-right text-base font-semibold">
        {formatRupiah(totals.total)}
      </dd>
    </dl>
  )
}
