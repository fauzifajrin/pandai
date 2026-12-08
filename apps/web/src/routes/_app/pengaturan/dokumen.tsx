import {
  formatDocumentNumber,
  type NumberReset,
  numberFormatProblem,
  numberResets,
} from '@fabrikasi/core/numbering'
import {
  type DocumentSettings,
  type DocumentSettingsInput,
  documentSettingsInput,
  taxModes,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useRef } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Field, FormActions } from '@/components/form-field'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { formatDate, taxModeLabel } from '@/lib/quotes'
import { numberResetLabel, numberTokens, settingsQuery } from '@/lib/settings'

export const Route = createFileRoute('/_app/pengaturan/dokumen')({
  component: DocumentSettingsPage,
})

function DocumentSettingsPage() {
  const { data } = useSuspenseQuery(settingsQuery)
  const queryClient = useQueryClient()
  const form = useForm<DocumentSettingsInput, unknown, DocumentSettings>({
    resolver: zodResolver(documentSettingsInput),
    defaultValues: data.documents,
  })
  const { errors, isDirty, isSubmitted } = form.formState
  const [format = '', code = '', reset, next] = useWatch({
    control: form.control,
    name: ['quoteNumberFormat', 'documentCode', 'quoteNumberReset', 'quoteNextNumber'],
  })

  const problem = numberFormatProblem(format.trim(), reset)
  const seq = Number(next)
  const preview =
    !problem && Number.isInteger(seq) && seq >= 1
      ? formatDocumentNumber(format.trim(), {
          seq,
          date: data.today,
          code: code.trim().toUpperCase(),
        })
      : null

  const save = useMutation({
    mutationFn: async (json: DocumentSettings) =>
      (await ok(client.api.settings.documents.$put({ json }))).json(),
    onSuccess: async (saved) => {
      queryClient.setQueryData(settingsQuery.queryKey, saved)
      form.reset(saved.documents)
      await queryClient.invalidateQueries({ queryKey: ['quotes', 'defaults'] })
    },
  })

  // Token buttons insert at the cursor of the format field.
  const formatInput = useRef<HTMLInputElement | null>(null)
  const { ref: registerFormatRef, ...formatField } = form.register('quoteNumberFormat')
  function insertToken(token: string) {
    const el = formatInput.current
    const value = form.getValues('quoteNumberFormat') ?? ''
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    form.setValue('quoteNumberFormat', value.slice(0, start) + token + value.slice(end), {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    })
    // setValue writes the uncontrolled input synchronously, so the caret can follow now.
    el?.focus()
    el?.setSelectionRange(start + token.length, start + token.length)
  }

  // Each reset mode has its own counter; follow it unless the number was typed in.
  const resetField = form.register('quoteNumberReset', {
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
      if (form.getFieldState('quoteNextNumber').isDirty) return
      form.setValue('quoteNextNumber', data.quoteLastNumbers[e.target.value as NumberReset] + 1)
    },
  })

  return (
    <form noValidate onSubmit={form.handleSubmit((d) => save.mutate(d))}>
      <fieldset disabled={!data.canEdit} className="grid gap-6">
        <Card>
          <CardHeader className="block">
            <CardTitle>Penomoran penawaran</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Nomor dibuat otomatis saat penawaran disimpan.
            </p>
          </CardHeader>
          <div className="grid gap-4 p-5 sm:grid-cols-[160px_minmax(0,1fr)]">
            <Field
              id="documentCode"
              label="Kode perusahaan"
              hint="Dipakai lewat {KODE}"
              error={errors.documentCode?.message}
            >
              <Input
                id="documentCode"
                className="uppercase"
                aria-invalid={!!errors.documentCode}
                {...form.register('documentCode')}
              />
            </Field>
            <Field
              id="quoteNumberFormat"
              label="Format nomor"
              error={errors.quoteNumberFormat?.message ?? problem ?? undefined}
            >
              <Input
                id="quoteNumberFormat"
                className="font-mono text-[13px]"
                spellCheck={false}
                aria-invalid={!!(errors.quoteNumberFormat || problem)}
                aria-describedby="number-tokens"
                {...formatField}
                ref={(el) => {
                  registerFormatRef(el)
                  formatInput.current = el
                }}
              />
              <div id="number-tokens" className="flex flex-wrap gap-1.5 pt-1">
                {numberTokens.map(({ token, label }) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => insertToken(token)}
                    title={`Sisipkan ${label}`}
                    className="cursor-pointer rounded-md border border-input bg-card px-2 py-0.5 text-xs text-muted-foreground hover:bg-hover hover:text-foreground disabled:cursor-default disabled:opacity-50"
                  >
                    <span className="font-mono">{token}</span> {label}
                  </button>
                ))}
              </div>
            </Field>

            <Field
              id="quoteNumberReset"
              label="Reset nomor"
              hint="Kalau reset, nomor kembali ke 1 di awal periode."
              className="sm:col-start-1"
            >
              <Select id="quoteNumberReset" {...resetField}>
                {numberResets.map((r) => (
                  <option key={r} value={r}>
                    {numberResetLabel[r]}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
              <Field
                id="quoteNextNumber"
                label="Nomor berikutnya"
                hint="Untuk melanjutkan nomor dari sistem lama."
                error={errors.quoteNextNumber?.message}
              >
                <Input
                  id="quoteNextNumber"
                  inputMode="numeric"
                  aria-invalid={!!errors.quoteNextNumber}
                  {...form.register('quoteNextNumber')}
                />
              </Field>
              <div className="grid content-start gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">Pratinjau</span>
                <output
                  htmlFor="quoteNumberFormat documentCode quoteNextNumber"
                  className="flex min-h-9 items-center rounded-lg bg-subtle px-3 font-mono text-sm font-medium tabular-nums"
                >
                  {preview ?? '—'}
                </output>
                <p className="text-[13px] text-faint">
                  Untuk penawaran bertanggal {formatDate(data.today)}.
                </p>
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader className="block">
            <CardTitle>Default penawaran baru</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Terisi otomatis di form penawaran, tetap bisa diubah per penawaran.
            </p>
          </CardHeader>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field
              id="quoteValidityDays"
              label="Masa berlaku (hari)"
              error={errors.quoteValidityDays?.message}
            >
              <Input
                id="quoteValidityDays"
                inputMode="numeric"
                aria-invalid={!!errors.quoteValidityDays}
                {...form.register('quoteValidityDays')}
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
            <Field
              id="quoteTerms"
              label="Syarat & ketentuan"
              error={errors.quoteTerms?.message}
              className="sm:col-span-2"
            >
              <Textarea
                id="quoteTerms"
                rows={5}
                placeholder={'1. Penawaran berlaku 14 hari\n2. DP 30% sebelum pekerjaan dimulai'}
                {...form.register('quoteTerms')}
              />
            </Field>
          </div>
        </Card>

        {data.canEdit ? (
          <FormActions
            dirty={isDirty}
            pending={save.isPending}
            saved={save.isSuccess}
            error={save.error?.message}
            onReset={() => form.reset()}
          />
        ) : null}
      </fieldset>
    </form>
  )
}
