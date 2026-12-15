import {
  calculateTotals,
  formatDecimalInput,
  formatRupiah,
  isEqual,
  parseDecimalInput,
  splitByPercent,
  sumDecimals,
} from '@fabrikasi/core/money'
import {
  type ProjectData,
  type ProjectInput,
  projectInput,
  taxModes,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { FileText, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { Controller, type FieldPath, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { FileAttachment } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { TotalsTable } from '@/components/quote-editor'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError, Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { customersQuery } from '@/lib/customers'
import { termPresets } from '@/lib/projects'
import { taxModeLabel } from '@/lib/quotes'
import { cn } from '@/lib/utils'

/** The accepted quote a project comes from. It fixes the customer. */
export type ProjectSource = {
  number: string
  customerName: string
  /** Quote value before PPN, to compare with the contract value. */
  subtotal?: string
  paymentTerms?: string | null
}

const num = (value: unknown) =>
  (typeof value === 'string' || typeof value === 'number' ? parseDecimalInput(value) : null) ?? '0'

const emptyTerm = (): ProjectInput['terms'][number] => ({
  label: '',
  percent: '',
  note: '',
  requiresBast: false,
})

export function ProjectEditor({
  defaultValues,
  taxRate,
  source,
  poFile: initialPoFile = null,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancel,
}: {
  defaultValues: ProjectInput
  taxRate: string
  source: ProjectSource | null
  /** The PO file already attached, to show its name. */
  poFile?: { id: string; name: string } | null
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: ProjectData) => void
  cancel: ReactNode
}) {
  const { data: customers } = useSuspenseQuery(customersQuery)
  const form = useForm<ProjectInput, unknown, ProjectData>({
    resolver: zodResolver(projectInput),
    defaultValues,
  })
  const { errors, isSubmitted } = form.formState
  const [poFile, setPoFile] = useState(initialPoFile)
  const { fields, append, remove, replace } = useFieldArray({
    control: form.control,
    name: 'terms',
  })
  const [contractValue, taxMode, terms] = useWatch({
    control: form.control,
    name: ['contractValue', 'taxMode', 'terms'],
  })

  const totals = useMemo(
    () =>
      calculateTotals([{ qty: 1, unitPrice: num(contractValue) }], {
        mode: taxMode,
        rate: taxRate,
      }),
    [contractValue, taxMode, taxRate],
  )
  const percents = (terms ?? []).map((t) => num(t?.percent))
  const amounts = splitByPercent(totals.total, percents)
  const percentTotal = sumDecimals(percents)
  const percentOk = isEqual(percentTotal, 100)
  const termsError = errors.terms?.root?.message ?? errors.terms?.message

  /** Reformats a typed number on blur: "1250000" → "1.250.000". */
  const decimal = (name: FieldPath<ProjectInput>) =>
    form.register(name, {
      onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(e.target.value)
        if (parsed !== null) form.setValue(name, formatDecimalInput(parsed))
      },
    })

  function applyPreset(preset: (typeof termPresets)[number]) {
    replace(preset.terms.map((t) => ({ ...t })))
    if (isSubmitted) void form.trigger('terms')
  }

  const differsFromQuote =
    source?.subtotal !== undefined &&
    parseDecimalInput(String(contractValue ?? '')) !== null &&
    !isEqual(num(contractValue), source.subtotal)

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 gap-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Detail proyek</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field
            id="name"
            label="Nama proyek"
            error={errors.name?.message}
            className="sm:col-span-2"
          >
            <Input
              id="name"
              placeholder="Kanopi & railing tangga gudang B"
              aria-invalid={!!errors.name}
              {...form.register('name')}
            />
          </Field>

          {source ? (
            <div className="grid content-start gap-1.5">
              <span className="text-[13px] font-medium text-muted-foreground">Pelanggan</span>
              <div className="flex min-h-9 items-center rounded-lg bg-subtle px-3 text-sm font-medium">
                {source.customerName}
              </div>
              <p className="flex items-center gap-1 text-[13px] text-faint">
                <FileText className="size-3.5" aria-hidden="true" />
                Dari penawaran {source.number}
              </p>
            </div>
          ) : (
            <Field id="customerId" label="Pelanggan" error={errors.customerId?.message}>
              <Select
                id="customerId"
                aria-invalid={!!errors.customerId}
                {...form.register('customerId')}
              >
                <option value="">Pilih pelanggan…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {customers.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">
                  Belum ada pelanggan.{' '}
                  <Link
                    to="/pelanggan"
                    className="font-medium text-accent-foreground hover:underline"
                  >
                    Tambah dulu di Pelanggan
                  </Link>
                </p>
              ) : null}
            </Field>
          )}

          <Field id="location" label="Lokasi pekerjaan" error={errors.location?.message}>
            <Input
              id="location"
              placeholder="Kawasan Industri Jababeka, Cikarang"
              {...form.register('location')}
            />
          </Field>

          <Field id="poNumber" label="No. PO / SPK" error={errors.poNumber?.message}>
            <Input id="poNumber" placeholder="PO/2026/0815" {...form.register('poNumber')} />
          </Field>
          <Field id="poDate" label="Tanggal PO" error={errors.poDate?.message}>
            <Input
              id="poDate"
              type="date"
              aria-invalid={!!errors.poDate}
              {...form.register('poDate')}
            />
          </Field>
          <div className="grid content-start gap-1.5 sm:col-span-2">
            <span className="text-[13px] font-medium text-muted-foreground">File PO / SPK</span>
            <Controller
              control={form.control}
              name="poFileId"
              render={({ field }) => (
                <FileAttachment
                  kind="po"
                  value={poFile}
                  emptyLabel="Lampirkan file PO"
                  onChange={(file) => {
                    setPoFile(file)
                    field.onChange(file?.id ?? null)
                  }}
                />
              )}
            />
          </div>
          <Field id="startDate" label="Tanggal mulai" error={errors.startDate?.message}>
            <Input
              id="startDate"
              type="date"
              aria-invalid={!!errors.startDate}
              {...form.register('startDate')}
            />
          </Field>
          <Field id="targetDate" label="Target selesai" error={errors.targetDate?.message}>
            <Input
              id="targetDate"
              type="date"
              aria-invalid={!!errors.targetDate}
              {...form.register('targetDate')}
            />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Nilai kontrak</CardTitle>
        </CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-6 p-5">
          <div className="grid w-full max-w-[320px] gap-4">
            <Field
              id="contractValue"
              label="Nilai kontrak sebelum PPN"
              error={errors.contractValue?.message}
              hint={
                source?.subtotal !== undefined ? (
                  <>
                    {differsFromQuote ? 'Berbeda dari penawaran: ' : 'Sesuai penawaran: '}
                    <span className="tabular-nums">{formatRupiah(source.subtotal)}</span>
                  </>
                ) : undefined
              }
            >
              <Input
                id="contractValue"
                inputMode="decimal"
                placeholder="0"
                className="text-right tabular-nums"
                aria-invalid={!!errors.contractValue}
                {...decimal('contractValue')}
              />
            </Field>
            <Field id="taxMode" label="Pajak">
              <Select id="taxMode" {...form.register('taxMode')}>
                {taxModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {taxModeLabel[mode]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <TotalsTable
            totals={totals}
            taxMode={taxMode}
            taxRate={taxRate}
            subtotalLabel="Nilai kontrak"
          />
        </div>
      </Card>

      <Card>
        <CardHeader className="block">
          <CardTitle>Termin pembayaran</CardTitle>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Persentase dari total kontrak. Dipakai untuk menagih invoice per termin.
          </p>
        </CardHeader>
        <div className="grid gap-4 p-5">
          {source?.paymentTerms ? (
            <p className="rounded-lg bg-subtle px-3 py-2 text-[13px] text-muted-foreground">
              Di penawaran: <span className="text-foreground">{source.paymentTerms}</span>
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[13px] text-faint">Pola cepat:</span>
            {termPresets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset)}
                className="cursor-pointer rounded-md border border-input bg-card px-2.5 py-1 text-xs text-muted-foreground hover:bg-hover hover:text-foreground"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {fields.length > 0 ? (
            <div className="grid gap-3 sm:gap-2">
              <div
                aria-hidden="true"
                className="hidden grid-cols-[minmax(0,1fr)_88px_minmax(0,1.3fr)_92px_140px_36px] gap-2 text-xs font-medium text-muted-foreground sm:grid"
              >
                <span>Termin</span>
                <span className="text-right">%</span>
                <span>Keterangan</span>
                <span>Syarat</span>
                <span className="text-right">Nilai</span>
                <span />
              </div>
              {fields.map((field, i) => {
                const e = errors.terms?.[i]
                return (
                  <div
                    key={field.id}
                    className="grid grid-cols-[minmax(0,1fr)_76px_36px] gap-2 border-b border-divider pb-3 last:border-0 sm:grid-cols-[minmax(0,1fr)_88px_minmax(0,1.3fr)_92px_140px_36px] sm:border-0 sm:pb-0"
                  >
                    <div className="col-start-1 row-start-1">
                      <Input
                        aria-label={`Nama termin ${i + 1}`}
                        placeholder="DP"
                        aria-invalid={!!e?.label}
                        {...form.register(`terms.${i}.label`)}
                      />
                      <FieldError>{e?.label?.message}</FieldError>
                    </div>
                    <div className="col-start-2 row-start-1">
                      <Input
                        aria-label={`Persen termin ${i + 1}`}
                        inputMode="decimal"
                        placeholder="0"
                        className="text-right tabular-nums"
                        aria-invalid={!!e?.percent}
                        {...decimal(`terms.${i}.percent`)}
                      />
                      <FieldError>{e?.percent?.message}</FieldError>
                    </div>
                    <div className="col-start-1 row-start-2 sm:col-start-3 sm:row-start-1">
                      <Input
                        aria-label={`Keterangan termin ${i + 1}`}
                        placeholder="Keterangan (opsional)"
                        {...form.register(`terms.${i}.note`)}
                      />
                    </div>
                    <label
                      className="col-span-3 col-start-1 row-start-3 flex min-h-9 items-center gap-2 text-[13px] text-muted-foreground sm:col-span-1 sm:col-start-4 sm:row-start-1"
                      title="Invoice termin ini hanya bisa dibuat dengan BAST yang sudah ditandatangani"
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        {...form.register(`terms.${i}.requiresBast`)}
                      />
                      <span>
                        Perlu BAST<span className="sm:hidden"> yang sudah ditandatangani</span>
                      </span>
                    </label>
                    <div className="col-span-2 col-start-2 row-start-2 flex min-h-9 items-center justify-end text-[13px] font-medium sm:text-sm tabular-nums sm:col-span-1 sm:col-start-5 sm:row-start-1">
                      {formatRupiah(amounts[i] ?? '0')}
                    </div>
                    <div className="col-start-3 row-start-1 sm:col-start-6">
                      <Button
                        variant="danger"
                        size="icon"
                        aria-label={`Hapus termin ${i + 1}`}
                        onClick={() => remove(i)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-divider px-4 py-5 text-center text-[13px] text-muted-foreground">
              Belum ada termin. Pilih pola cepat di atas atau tambah manual.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button size="sm" onClick={() => append(emptyTerm())} disabled={fields.length >= 12}>
              <Plus aria-hidden="true" />
              Tambah termin
            </Button>
            {fields.length > 0 ? (
              <p
                aria-live="polite"
                className={cn(
                  'text-sm tabular-nums',
                  percentOk ? 'text-muted-foreground' : 'font-medium text-warn',
                )}
              >
                Total {formatDecimalInput(percentTotal)}%{percentOk ? '' : ' · harus 100%'}
              </p>
            ) : null}
          </div>
          {termsError && !percentOk ? <p className="text-[13px] text-err">{termsError}</p> : null}

          <div className="grid gap-1.5 border-t border-divider pt-4 sm:grid-cols-[160px_minmax(0,1fr)] sm:items-start sm:gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="retentionPercent">Retensi ditahan (%)</Label>
              <Input
                id="retentionPercent"
                inputMode="decimal"
                className="text-right tabular-nums"
                aria-invalid={!!errors.retentionPercent}
                {...decimal('retentionPercent')}
              />
            </div>
            <p className="text-[13px] text-muted-foreground sm:pt-7">
              Dipotong dari setiap invoice termin, lalu ditagih terpisah setelah masa pemeliharaan.
              Biarkan 0 kalau retensi sudah jadi termin sendiri di atas.
            </p>
            <FieldError>{errors.retentionPercent?.message}</FieldError>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Catatan internal</CardTitle>
        </CardHeader>
        <div className="p-5">
          <Textarea
            id="notes"
            aria-label="Catatan internal"
            rows={4}
            placeholder="Akses lokasi, kontak lapangan, hal yang perlu diingat tim"
            {...form.register('notes')}
          />
          <p className="mt-1.5 text-xs text-faint">Hanya terlihat oleh tim.</p>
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
