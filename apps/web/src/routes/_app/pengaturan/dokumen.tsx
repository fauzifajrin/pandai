import {
  constructionQualificationLabel,
  constructionQualifications,
} from '@fabrikasi/core/invoicing'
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
  quoteTextFor,
  taxModes,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useRef } from 'react'
import { type UseFormReturn, useForm, useWatch } from 'react-hook-form'
import { DocumentStyleCard } from '@/components/document-style-card'
import { Field, FormActions } from '@/components/form-field'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { formatDate, taxModeLabel } from '@/lib/quotes'
import { numberResetLabel, numberTokens, settingsQuery } from '@/lib/settings'

const purchaseTermsPlaceholder =
  'Barang dikirim sesuai spesifikasi, jumlah dan jadwal di PO ini.\nSetiap pengiriman disertai surat jalan yang mencantumkan nomor PO.'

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
  const { errors, isDirty } = form.formState
  const [template = 'klasik', language = 'en'] = useWatch({
    control: form.control,
    name: ['documentTemplate', 'documentLanguage'],
  })
  const quoteText = quoteTextFor(template, language)

  const save = useMutation({
    mutationFn: async (json: DocumentSettings) =>
      (await ok(client.api.settings.documents.$put({ json }))).json(),
    onSuccess: async (saved) => {
      queryClient.setQueryData(settingsQuery.queryKey, saved)
      form.reset(saved.documents)
      await queryClient.invalidateQueries({ queryKey: ['quotes', 'defaults'] })
      await queryClient.invalidateQueries({ queryKey: ['projects', 'defaults'] })
      await queryClient.invalidateQueries({ queryKey: ['invoices', 'defaults'] })
      await queryClient.invalidateQueries({ queryKey: ['purchases', 'defaults'] })
    },
  })

  return (
    <form noValidate onSubmit={form.handleSubmit((d) => save.mutate(d))}>
      <fieldset disabled={!data.canEdit} className="grid gap-6">
        <DocumentStyleCard form={form} />

        <Card>
          <CardHeader className="block">
            <CardTitle>Penomoran dokumen</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Nomor dibuat otomatis saat dokumen disimpan.
            </p>
          </CardHeader>
          <div className="grid gap-4 border-b border-divider p-5 sm:grid-cols-[160px_minmax(0,1fr)]">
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
          </div>
          <NumberFormatFields
            doc="quote"
            title="Penawaran"
            form={form}
            lastNumbers={data.quoteLastNumbers}
            today={data.today}
          />
          <NumberFormatFields
            doc="project"
            title="Proyek"
            form={form}
            lastNumbers={data.projectLastNumbers}
            today={data.today}
          />
          <NumberFormatFields
            doc="invoice"
            title="Invoice"
            form={form}
            lastNumbers={data.invoiceLastNumbers}
            today={data.today}
          />
          <NumberFormatFields
            doc="receipt"
            title="Kwitansi"
            form={form}
            lastNumbers={data.receiptLastNumbers}
            today={data.today}
          />
          <NumberFormatFields
            doc="delivery"
            title="Surat jalan"
            form={form}
            lastNumbers={data.deliveryLastNumbers}
            today={data.today}
          />
          <NumberFormatFields
            doc="bast"
            title="BAST"
            form={form}
            lastNumbers={data.bastLastNumbers}
            today={data.today}
          />
          <NumberFormatFields
            doc="purchase"
            title="PO pembelian"
            form={form}
            lastNumbers={data.purchaseLastNumbers}
            today={data.today}
          />
        </Card>

        <Card>
          <CardHeader className="block">
            <CardTitle>Invoice &amp; pajak</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Tarif PPN, PPh 23 dan PPh final 4(2) diambil dari aturan yang berlaku pada tanggal
              dokumen, jadi tidak perlu diubah di sini saat tarif berganti.
            </p>
          </CardHeader>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field
              id="invoiceDueDays"
              label="Jatuh tempo invoice (hari)"
              hint="Dihitung dari tanggal invoice."
              error={errors.invoiceDueDays?.message}
            >
              <Input
                id="invoiceDueDays"
                inputMode="numeric"
                aria-invalid={!!errors.invoiceDueDays}
                {...form.register('invoiceDueDays')}
              />
            </Field>
            <Field
              id="constructionQualification"
              label="Kualifikasi SBU (jasa konstruksi)"
              hint="Menentukan tarif PPh final 4(2) yang dipotong customer: 1,75%, 2,65% atau 4%."
            >
              <Select
                id="constructionQualification"
                {...form.register('constructionQualification')}
              >
                <option value="">Belum diisi</option>
                {constructionQualifications.map((q) => (
                  <option key={q} value={q}>
                    {constructionQualificationLabel[q]}
                  </option>
                ))}
              </Select>
            </Field>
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
            <Field
              id="quoteOpening"
              label="Kalimat pembuka"
              hint="Dicetak di atas tabel penawaran. Kosongkan untuk memakai kalimat bawaan."
              error={errors.quoteOpening?.message}
              className="sm:col-span-2"
            >
              <Textarea
                id="quoteOpening"
                rows={2}
                placeholder={quoteText.opening}
                {...form.register('quoteOpening')}
              />
            </Field>
            <Field
              id="quoteClosing"
              label="Kalimat penutup"
              hint="Dicetak di bawah syarat dan ketentuan, sebelum tanda tangan."
              error={errors.quoteClosing?.message}
              className="sm:col-span-2"
            >
              <Textarea
                id="quoteClosing"
                rows={2}
                placeholder={quoteText.closing}
                {...form.register('quoteClosing')}
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader className="block">
            <CardTitle>Default PO pembelian</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Terisi otomatis di PO baru, tetap bisa diubah per PO.
            </p>
          </CardHeader>
          <div className="grid gap-4 p-5">
            <Field
              id="purchaseTerms"
              label="Ketentuan PO"
              hint="Satu ketentuan per baris, dicetak sebagai poin. Kosongkan untuk memakai ketentuan bawaan."
              error={errors.purchaseTerms?.message}
            >
              <Textarea
                id="purchaseTerms"
                rows={4}
                placeholder={purchaseTermsPlaceholder}
                {...form.register('purchaseTerms')}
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

const fieldNames = {
  quote: { format: 'quoteNumberFormat', reset: 'quoteNumberReset', next: 'quoteNextNumber' },
  project: {
    format: 'projectNumberFormat',
    reset: 'projectNumberReset',
    next: 'projectNextNumber',
  },
  invoice: {
    format: 'invoiceNumberFormat',
    reset: 'invoiceNumberReset',
    next: 'invoiceNextNumber',
  },
  receipt: {
    format: 'receiptNumberFormat',
    reset: 'receiptNumberReset',
    next: 'receiptNextNumber',
  },
  delivery: {
    format: 'deliveryNumberFormat',
    reset: 'deliveryNumberReset',
    next: 'deliveryNextNumber',
  },
  bast: { format: 'bastNumberFormat', reset: 'bastNumberReset', next: 'bastNextNumber' },
  purchase: {
    format: 'purchaseNumberFormat',
    reset: 'purchaseNumberReset',
    next: 'purchaseNextNumber',
  },
} as const

/** Format, reset and next number for one document type, with a live preview. */
function NumberFormatFields({
  doc,
  title,
  form,
  lastNumbers,
  today,
}: {
  doc: keyof typeof fieldNames
  title: string
  form: UseFormReturn<DocumentSettingsInput, unknown, DocumentSettings>
  lastNumbers: Record<NumberReset, number>
  today: string
}) {
  const names = fieldNames[doc]
  const { errors, isSubmitted } = form.formState
  const [format = '', code = '', reset, next] = useWatch({
    control: form.control,
    name: [names.format, 'documentCode', names.reset, names.next],
  })

  const problem = numberFormatProblem(format.trim(), reset)
  const seq = Number(next)
  const preview =
    !problem && Number.isInteger(seq) && seq >= 1
      ? formatDocumentNumber(format.trim(), { seq, date: today, code: code.trim().toUpperCase() })
      : null

  // Token buttons insert at the cursor of the format field.
  const formatInput = useRef<HTMLInputElement | null>(null)
  const { ref: registerFormatRef, ...formatField } = form.register(names.format)
  function insertToken(token: string) {
    const el = formatInput.current
    const value = form.getValues(names.format) ?? ''
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    form.setValue(names.format, value.slice(0, start) + token + value.slice(end), {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    })
    // setValue writes the uncontrolled input synchronously, so the caret can follow now.
    el?.focus()
    el?.setSelectionRange(start + token.length, start + token.length)
  }

  // Each reset mode has its own counter; follow it unless the number was typed in.
  const resetField = form.register(names.reset, {
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
      if (form.getFieldState(names.next).isDirty) return
      form.setValue(names.next, lastNumbers[e.target.value as NumberReset] + 1)
    },
  })

  const id = (name: string) => `${doc}-${name}`
  const formatError = errors[names.format]?.message ?? problem ?? undefined

  return (
    <section
      aria-labelledby={id('title')}
      className="grid gap-4 border-b border-divider p-5 last:border-0 sm:grid-cols-[160px_minmax(0,1fr)]"
    >
      <h3 id={id('title')} className="text-sm font-semibold sm:col-span-2">
        {title}
      </h3>
      <Field id={id('format')} label="Format nomor" error={formatError} className="sm:col-span-2">
        <Input
          id={id('format')}
          className="font-mono text-[13px]"
          spellCheck={false}
          aria-invalid={!!formatError}
          aria-describedby={id('tokens')}
          {...formatField}
          ref={(el) => {
            registerFormatRef(el)
            formatInput.current = el
          }}
        />
        <div id={id('tokens')} className="flex flex-wrap gap-1.5 pt-1">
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
        id={id('reset')}
        label="Reset nomor"
        hint="Kalau reset, nomor kembali ke 1 di awal periode."
      >
        <Select id={id('reset')} {...resetField}>
          {numberResets.map((r) => (
            <option key={r} value={r}>
              {numberResetLabel[r]}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
        <Field
          id={id('next')}
          label="Nomor berikutnya"
          hint="Untuk melanjutkan nomor dari sistem lama."
          error={errors[names.next]?.message}
        >
          <Input
            id={id('next')}
            inputMode="numeric"
            aria-invalid={!!errors[names.next]}
            {...form.register(names.next)}
          />
        </Field>
        <div className="grid content-start gap-1.5">
          <span className="text-[13px] font-medium text-muted-foreground">Pratinjau</span>
          <output
            htmlFor={`${id('format')} documentCode ${id('next')}`}
            className="flex min-h-9 items-center rounded-lg bg-subtle px-3 font-mono text-sm font-medium tabular-nums"
          >
            {preview ?? '—'}
          </output>
          <p className="text-[13px] text-faint">Untuk dokumen bertanggal {formatDate(today)}.</p>
        </div>
      </div>
    </section>
  )
}
