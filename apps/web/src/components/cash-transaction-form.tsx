import { projectCostTypeLabel } from '@fabrikasi/core/cashbook'
import { formatDecimalInput, parseDecimalInput } from '@fabrikasi/core/money'
import {
  type CashDirection,
  type CashTransactionData,
  type CashTransactionInput,
  cashTransactionInput,
  projectCostTypes,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useSuspenseQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { FileAttachment } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { FieldError } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { cashAccountsQuery, cashCategoriesQuery, cashProjectsQuery } from '@/lib/cash'
import { cn } from '@/lib/utils'
import { vendorOptionsQuery } from '@/lib/vendors'

const choice =
  'flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground has-checked:bg-card has-checked:text-foreground has-checked:shadow-card has-focus-visible:outline-3 has-focus-visible:outline-primary/25 [&_svg]:size-4'

/** Picks one value from a few, as a row of buttons backed by radio inputs. */
export function Choices<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  labels,
  icons,
  className,
}: {
  name: string
  legend: string
  options: readonly T[]
  value: T | null | undefined
  onChange: (value: T) => void
  labels: Record<T, string>
  icons?: Partial<Record<T, ReactNode>>
  className?: string
}) {
  return (
    <fieldset className={cn('min-w-0', className)}>
      <legend className="mb-1.5 text-[13px] font-medium text-muted-foreground">{legend}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-subtle p-1">
        {options.map((option) => (
          <label key={option} className={choice}>
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {icons?.[option]}
            {labels[option]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function CashTransactionForm({
  defaultValues,
  receiptFile: initialReceipt = null,
  projectCostOnly = false,
  submitLabel,
  pending,
  error,
  onSubmit,
  actions,
}: {
  defaultValues: CashTransactionInput
  receiptFile?: { id: string; name: string } | null
  /** Field staff: money out, allocated to a project. */
  projectCostOnly?: boolean
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: CashTransactionData) => void
  /** Cancel link and other buttons beside submit. */
  actions: ReactNode
}) {
  const { data: accounts } = useSuspenseQuery(cashAccountsQuery)
  const { data: categories } = useSuspenseQuery(cashCategoriesQuery)
  const { data: projects } = useSuspenseQuery(cashProjectsQuery)
  const { data: vendors } = useSuspenseQuery(vendorOptionsQuery)
  const form = useForm<CashTransactionInput, unknown, CashTransactionData>({
    resolver: zodResolver(cashTransactionInput),
    defaultValues,
  })
  const { errors } = form.formState
  const [receipt, setReceipt] = useState(initialReceipt)
  const [direction, projectId, categoryId, accountId] = useWatch({
    control: form.control,
    name: ['direction', 'projectId', 'categoryId', 'accountId'],
  })

  // Archived choices stay visible only when the transaction already uses them.
  const accountOptions = accounts.filter((a) => !a.archived || a.id === defaultValues.accountId)
  const categoryOptions = categories.filter(
    (c) => c.direction === direction && (!c.archived || c.id === defaultValues.categoryId),
  )
  const vendorOptions = vendors.filter((v) => v.active || v.id === defaultValues.vendorId)
  const projectOptions =
    defaultValues.projectId && !projects.some((p) => p.id === defaultValues.projectId)
      ? [{ id: defaultValues.projectId, number: '', name: 'Proyek saat ini' }, ...projects]
      : projects

  function setDirection(next: CashDirection) {
    form.setValue('direction', next)
    const current = categories.find((c) => c.id === categoryId)
    if (current && current.direction !== next) form.setValue('categoryId', '')
  }

  function submit(data: CashTransactionData) {
    if (projectCostOnly && !data.projectId) {
      form.setError('projectId', { message: 'Pilih proyek' })
      return
    }
    onSubmit(data)
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(submit)} className="grid gap-5">
      {error ? (
        <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
          {error}
        </p>
      ) : null}

      <Card className="grid gap-5 p-5">
        {projectCostOnly ? null : (
          <Choices
            name="direction"
            legend="Jenis transaksi"
            options={['out', 'in'] as const}
            value={direction}
            onChange={setDirection}
            labels={{ out: 'Uang keluar', in: 'Uang masuk' }}
            icons={{
              out: <ArrowUpRight aria-hidden="true" className="text-err" />,
              in: <ArrowDownLeft aria-hidden="true" className="text-ok" />,
            }}
            className="max-w-[360px]"
          />
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="amount" label="Jumlah" error={errors.amount?.message}>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-faint">
                Rp
              </span>
              <Input
                id="amount"
                inputMode="decimal"
                placeholder="0"
                autoComplete="off"
                className="pl-9 text-right text-base font-medium tabular-nums"
                aria-invalid={!!errors.amount}
                {...form.register('amount', {
                  onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
                    const parsed = parseDecimalInput(e.target.value)
                    if (parsed !== null) form.setValue('amount', formatDecimalInput(parsed))
                  },
                })}
              />
            </div>
          </Field>
          <Field id="date" label="Tanggal" error={errors.date?.message}>
            <Input id="date" type="date" aria-invalid={!!errors.date} {...form.register('date')} />
          </Field>
          <Field
            id="description"
            label="Keterangan"
            error={errors.description?.message}
            className="sm:col-span-2"
          >
            <Input
              id="description"
              placeholder={
                direction === 'out' ? 'Misal: Plat 6mm 4x8 2 lembar' : 'Misal: DP PT Sinar Baja'
              }
              aria-invalid={!!errors.description}
              {...form.register('description')}
            />
          </Field>
          <Field
            id="accountId"
            label={direction === 'out' ? 'Dibayar dari' : 'Masuk ke'}
            error={errors.accountId?.message}
          >
            <Select
              id="accountId"
              aria-invalid={!!errors.accountId}
              {...form.register('accountId')}
            >
              {accountId ? null : <option value="">Pilih akun</option>}
              {accountOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.archived ? ' (diarsipkan)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="categoryId" label="Kategori" error={errors.categoryId?.message}>
            <Select
              id="categoryId"
              aria-invalid={!!errors.categoryId}
              {...form.register('categoryId')}
            >
              <option value="">Pilih kategori</option>
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.archived ? ' (diarsipkan)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          {direction === 'out' && vendorOptions.length > 0 ? (
            <Field
              id="vendorId"
              label="Dibayar ke"
              hint="Vendor atau subkon, supaya belanja per vendor bisa dilihat."
              className="sm:col-span-2"
            >
              <Select id="vendorId" {...form.register('vendorId')}>
                <option value="">Bukan ke vendor tercatat</option>
                {vendorOptions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.supplies ? ` · ${v.supplies}` : ''}
                    {v.active ? '' : ' (nonaktif)'}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
      </Card>

      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <Field
          id="projectId"
          label="Proyek"
          error={errors.projectId?.message}
          hint={
            projectCostOnly
              ? undefined
              : direction === 'out'
                ? 'Isi kalau biaya ini untuk proyek tertentu, supaya masuk hitungan laba proyek.'
                : 'Opsional.'
          }
          className="sm:col-span-2"
        >
          <Select id="projectId" aria-invalid={!!errors.projectId} {...form.register('projectId')}>
            <option value="">{projectCostOnly ? 'Pilih proyek' : 'Bukan untuk proyek'}</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.number ? `${p.number} · ` : ''}
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        {direction === 'out' && projectId ? (
          <Controller
            control={form.control}
            name="costType"
            render={({ field }) => (
              <div className="sm:col-span-2">
                <Choices
                  name="costType"
                  legend="Jenis biaya"
                  options={projectCostTypes}
                  value={field.value}
                  onChange={field.onChange}
                  labels={projectCostTypeLabel}
                  className="max-w-[480px]"
                />
                <FieldError>{errors.costType?.message}</FieldError>
              </div>
            )}
          />
        ) : null}
        <Controller
          control={form.control}
          name="receiptFileId"
          render={({ field }) => (
            <div className="grid gap-1.5 sm:col-span-2">
              <span className="text-[13px] font-medium text-muted-foreground">Foto nota</span>
              <FileAttachment
                kind="receipt"
                value={receipt}
                emptyLabel="Lampirkan foto nota"
                onChange={(file) => {
                  setReceipt(file)
                  field.onChange(file?.id ?? null)
                }}
                className="max-w-[480px]"
              />
            </div>
          )}
        />
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {actions}
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Menyimpan…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
