import { bastStatement } from '@fabrikasi/core/handover'
import { type BastData, type BastInput, bastInput } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'

export type BastContext = {
  project: { id: string; number: string; name: string }
  lastProgress?: number | null
}

const progressChoices = [25, 50, 75, 100]

export function BastEditor({
  defaultValues,
  context,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancel,
}: {
  defaultValues: BastInput
  context: BastContext
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: BastData) => void
  cancel: ReactNode
}) {
  const form = useForm<BastInput, unknown, BastData>({
    resolver: zodResolver(bastInput),
    defaultValues,
  })
  const { errors } = form.formState
  const [scopeOfWork, progress] = useWatch({
    control: form.control,
    name: ['scopeOfWork', 'progress'],
  })

  const party = (n: 1 | 2, title: string, hint: string) => (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <span className="text-[13px] text-muted-foreground">{hint}</span>
      </CardHeader>
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field id={`party${n}Name`} label="Nama" error={errors[`party${n}Name`]?.message}>
          <Input
            id={`party${n}Name`}
            aria-invalid={!!errors[`party${n}Name`]}
            {...form.register(`party${n}Name`)}
          />
        </Field>
        <Field id={`party${n}Title`} label="Jabatan">
          <Input
            id={`party${n}Title`}
            placeholder={n === 1 ? 'Site manager' : 'Direktur'}
            {...form.register(`party${n}Title`)}
          />
        </Field>
        <Field
          id={`party${n}Company`}
          label="Perusahaan"
          error={errors[`party${n}Company`]?.message}
          className="sm:col-span-2"
        >
          <Input
            id={`party${n}Company`}
            aria-invalid={!!errors[`party${n}Company`]}
            {...form.register(`party${n}Company`)}
          />
        </Field>
        <Field
          id={`party${n}Address`}
          label="Alamat"
          error={errors[`party${n}Address`]?.message}
          className="sm:col-span-2"
        >
          <Textarea
            id={`party${n}Address`}
            rows={2}
            aria-invalid={!!errors[`party${n}Address`]}
            {...form.register(`party${n}Address`)}
          />
        </Field>
      </div>
    </Card>
  )

  const percent = Number(progress)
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
        {context.lastProgress ? `. BAST sebelumnya: ${context.lastProgress}%.` : '.'}
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Serah terima</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field
            id="scopeOfWork"
            label="Pekerjaan"
            error={errors.scopeOfWork?.message}
            className="sm:col-span-2"
          >
            <Input
              id="scopeOfWork"
              aria-invalid={!!errors.scopeOfWork}
              placeholder="Fabrikasi dan pemasangan railing tangga"
              {...form.register('scopeOfWork')}
            />
          </Field>
          <Field id="progress" label="Progres (%)" error={errors.progress?.message}>
            <Input
              id="progress"
              inputMode="numeric"
              className="max-w-28 text-right tabular-nums"
              aria-invalid={!!errors.progress}
              {...form.register('progress')}
            />
            <div className="flex flex-wrap gap-1.5">
              {progressChoices.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="rounded-full border border-chrome px-2.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
                  onClick={() => form.setValue('progress', String(p), { shouldValidate: true })}
                >
                  {p}%
                </button>
              ))}
            </div>
          </Field>
          <Field id="reference" label="No. referensi" hint="Nomor PO atau kontrak dari customer">
            <Input id="reference" {...form.register('reference')} />
          </Field>
          <Field id="date" label="Tanggal" error={errors.date?.message}>
            <Input id="date" type="date" aria-invalid={!!errors.date} {...form.register('date')} />
          </Field>
          <Field id="location" label="Kota" error={errors.location?.message}>
            <Input
              id="location"
              placeholder="Cikarang"
              aria-invalid={!!errors.location}
              {...form.register('location')}
            />
          </Field>
        </div>
        {scopeOfWork && percent >= 1 && percent <= 100 ? (
          <p className="mx-5 mb-5 rounded-lg bg-subtle px-4 py-3 text-[13px] leading-relaxed text-muted-foreground">
            {bastStatement({ scopeOfWork, progress: percent })}
          </p>
        ) : null}
      </Card>

      {party(1, 'Pihak pertama', 'Customer yang menerima')}
      {party(2, 'Pihak kedua', 'Perusahaanmu yang menyerahkan')}

      <Card>
        <CardHeader>
          <CardTitle>Catatan</CardTitle>
        </CardHeader>
        <div className="grid gap-1.5 p-5">
          <Textarea id="notes" aria-label="Catatan" rows={2} {...form.register('notes')} />
          <p className="text-xs text-faint">
            Dicetak di bawah pernyataan, misalnya sisa pekerjaan.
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
