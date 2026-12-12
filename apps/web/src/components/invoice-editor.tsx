import { retentionAmount } from '@fabrikasi/core/invoicing'
import {
  calculateTotals,
  formatDecimalInput,
  formatRupiah,
  parseDecimalInput,
  sumDecimals,
} from '@fabrikasi/core/money'
import { addDays } from '@fabrikasi/core/numbering'
import {
  type InvoiceData,
  type InvoiceInput,
  invoiceInput,
  taxModes,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Info } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import { type UseFormRegisterReturn, type UseFormReturn, useForm, useWatch } from 'react-hook-form'
import { LineItemsCard, type LineItemsForm, lineNumbers, num } from '@/components/line-items'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError, Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { customersQuery } from '@/lib/customers'
import { bastsQuery } from '@/lib/handovers'
import { useFeature } from '@/lib/me'
import { formatDate, taxModeLabel } from '@/lib/quotes'

type TaxMode = (typeof taxModes)[number]

/** Where the invoice comes from, shown above the form. */
export type InvoiceContext = {
  project: { id: string; number: string; name: string } | null
  term: { label: string; percent: string; requiresBast?: boolean } | null
  quote: { id: string; number: string } | null
  retention: { held: string; billed: string; outstanding: string } | null
}

const dueChoices = [7, 14, 30, 45]

export function InvoiceEditor({
  defaultValues,
  context,
  ppnRate,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancel,
}: {
  defaultValues: InvoiceInput
  context: InvoiceContext
  ppnRate: string
  submitLabel: string
  pending: boolean
  error?: string | null
  onSubmit: (data: InvoiceData) => void
  cancel: ReactNode
}) {
  const handovers = useFeature('handovers')
  const { data: customers } = useSuspenseQuery(customersQuery)
  const form = useForm<InvoiceInput, unknown, InvoiceData>({
    resolver: zodResolver(invoiceInput),
    defaultValues,
  })
  const { errors } = form.formState
  const kind = defaultValues.kind
  // A termin or retention invoice bills the project's customer; a quote fixes its customer too.
  const customerLocked = kind !== 'regular' || Boolean(defaultValues.quoteId)
  const customerName = customers.find((c) => c.id === defaultValues.customerId)?.name ?? ''

  const [items, taxMode, retentionPercent, issueDate] = useWatch({
    control: form.control,
    name: ['items', 'taxMode', 'retentionPercent', 'issueDate'],
  })
  const totals = useMemo(
    () => calculateTotals(lineNumbers(items), { mode: taxMode, rate: ppnRate }),
    [items, taxMode, ppnRate],
  )
  const retention = retentionAmount(totals.subtotal, num(retentionPercent))

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 gap-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
          {error}
        </p>
      ) : null}

      <SourceNote context={context} />

      <Card>
        <CardHeader>
          <CardTitle>Detail invoice</CardTitle>
        </CardHeader>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <Label htmlFor="customerId">Pelanggan</Label>
            {customerLocked ? (
              <Input id="customerId" value={customerName} readOnly className="bg-subtle" />
            ) : (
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
            )}
            <FieldError>{errors.customerId?.message}</FieldError>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="attention">Up. / kontak</Label>
            <Input id="attention" placeholder="Ibu Sari, Finance" {...form.register('attention')} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="subject">Perihal</Label>
            <Input
              id="subject"
              aria-invalid={!!errors.subject}
              placeholder="Ducting exhaust · DP"
              {...form.register('subject')}
            />
            <FieldError>{errors.subject?.message}</FieldError>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="issueDate">Tanggal invoice</Label>
            <Input
              id="issueDate"
              type="date"
              aria-invalid={!!errors.issueDate}
              {...form.register('issueDate')}
            />
            <FieldError>{errors.issueDate?.message}</FieldError>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="dueDate">Jatuh tempo</Label>
            <Input
              id="dueDate"
              type="date"
              aria-invalid={!!errors.dueDate}
              {...form.register('dueDate')}
            />
            <div className="flex flex-wrap gap-1.5">
              {dueChoices.map((days) => (
                <button
                  key={days}
                  type="button"
                  className="rounded-full border border-chrome px-2.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
                  onClick={() =>
                    issueDate &&
                    form.setValue('dueDate', addDays(issueDate, days), { shouldValidate: true })
                  }
                >
                  {days} hari
                </button>
              ))}
            </div>
            <FieldError>{errors.dueDate?.message}</FieldError>
          </div>
          {defaultValues.projectId ? (
            <BastField
              projectId={defaultValues.projectId}
              required={Boolean(context.term?.requiresBast) && handovers}
              canCreate={handovers}
              error={errors.bastId?.message}
              register={form.register('bastId')}
            />
          ) : null}
        </div>
      </Card>

      <LineItemsCard form={form as unknown as UseFormReturn<LineItemsForm>}>
        <div className="flex flex-wrap items-start justify-between gap-6 p-5">
          <div className="grid w-full max-w-[320px] content-start gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="taxMode">Pajak</Label>
              {kind === 'retention' ? (
                <p className="text-sm text-muted-foreground">
                  Tanpa PPN. PPN atas retensi sudah ditagih di invoice termin.
                </p>
              ) : (
                <Select id="taxMode" {...form.register('taxMode')}>
                  {taxModes.map((mode) => (
                    <option key={mode} value={mode}>
                      {taxModeLabel[mode]}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            {kind === 'term' ? (
              <div className="grid gap-1.5">
                <Label htmlFor="retentionPercent">Retensi ditahan (%)</Label>
                <Input
                  id="retentionPercent"
                  inputMode="decimal"
                  className="max-w-28 text-right tabular-nums"
                  aria-invalid={!!errors.retentionPercent}
                  {...form.register('retentionPercent', {
                    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
                      const parsed = parseDecimalInput(e.target.value)
                      if (parsed !== null)
                        form.setValue('retentionPercent', formatDecimalInput(parsed))
                    },
                  })}
                />
                <p className="text-xs text-faint">
                  Dipotong dari nilai sebelum PPN, lalu ditagih terpisah setelah masa pemeliharaan.
                </p>
                <FieldError>{errors.retentionPercent?.message}</FieldError>
              </div>
            ) : null}
          </div>
          <InvoiceTotals
            totals={totals}
            taxMode={taxMode}
            taxRate={ppnRate}
            retentionPercent={num(retentionPercent)}
            retention={retention}
          />
        </div>
        {taxMode !== 'none' ? (
          <p className="px-5 pb-4 text-xs text-faint">
            Tarif PPN mengikuti aturan yang berlaku pada tanggal invoice.
          </p>
        ) : null}
      </LineItemsCard>

      <Card>
        <CardHeader>
          <CardTitle>Catatan</CardTitle>
        </CardHeader>
        <div className="grid gap-1.5 p-5">
          <Textarea id="notes" aria-label="Catatan" rows={3} {...form.register('notes')} />
          <p className="text-xs text-faint">Dicetak di invoice, misalnya syarat pembayaran.</p>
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

function SourceNote({ context }: { context: InvoiceContext }) {
  let text: ReactNode = null
  if (context.term && context.project) {
    text = (
      <>
        Termin <strong>{context.term.label}</strong> ({formatDecimalInput(context.term.percent)}%)
        dari proyek{' '}
        <Link
          to="/proyek/$id"
          params={{ id: context.project.id }}
          className="font-medium text-accent-foreground hover:underline"
        >
          {context.project.number} · {context.project.name}
        </Link>
        . Nilainya dari kontrak sebelum PPN.
      </>
    )
  } else if (context.retention && context.project) {
    text = (
      <>
        Retensi proyek {context.project.number} yang belum ditagih:{' '}
        <strong>{formatRupiah(context.retention.outstanding)}</strong> (ditahan{' '}
        {formatRupiah(context.retention.held)}, sudah ditagih{' '}
        {formatRupiah(context.retention.billed)}
        ).
      </>
    )
  } else if (context.quote) {
    text = (
      <>
        Item disalin dari penawaran{' '}
        <Link
          to="/penawaran/$id"
          params={{ id: context.quote.id }}
          className="font-medium text-accent-foreground hover:underline"
        >
          {context.quote.number}
        </Link>
        .
      </>
    )
  }
  if (!text) return null
  return (
    <p className="flex gap-2 rounded-lg border border-info/20 bg-info-bg px-4 py-3 text-sm text-info">
      <Info className="mt-0.5 size-4 flex-none" aria-hidden="true" />
      <span>{text}</span>
    </p>
  )
}

/** Totals of an invoice, with the retention held back and what is billed now. */
export function InvoiceTotals({
  totals,
  taxMode,
  taxRate,
  retentionPercent,
  retention,
}: {
  totals: { subtotal: string; taxBase: string; tax: string; total: string }
  taxMode: TaxMode
  taxRate: string
  retentionPercent: string
  retention: string
}) {
  const hasRetention = Number(retention) > 0
  const amountDue = sumDecimals([totals.total, `-${retention}`])
  return (
    <dl className="ml-auto grid w-full max-w-[380px] grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm tabular-nums">
      <dt className="text-muted-foreground">Subtotal</dt>
      <dd className="text-right">{formatRupiah(totals.subtotal)}</dd>
      {taxMode === 'ppn_dpp_nilai_lain' ? (
        <>
          <dt className="text-muted-foreground">DPP nilai lain (11/12)</dt>
          <dd className="text-right">{formatRupiah(totals.taxBase)}</dd>
        </>
      ) : null}
      {taxMode !== 'none' ? (
        <>
          <dt className="text-muted-foreground">PPN {formatDecimalInput(taxRate)}%</dt>
          <dd className="text-right">{formatRupiah(totals.tax)}</dd>
        </>
      ) : null}
      <dt
        className={
          hasRetention ? 'text-muted-foreground' : 'border-t border-divider pt-2 font-semibold'
        }
      >
        Total
      </dt>
      <dd
        className={
          hasRetention
            ? 'text-right'
            : 'border-t border-divider pt-2 text-right text-base font-semibold'
        }
      >
        {formatRupiah(totals.total)}
      </dd>
      {hasRetention ? (
        <>
          <dt className="text-muted-foreground">
            Retensi {formatDecimalInput(retentionPercent)}% ditahan
          </dt>
          <dd className="text-right text-warn">−{formatRupiah(retention)}</dd>
          <dt className="border-t border-divider pt-2 font-semibold">Jumlah ditagih</dt>
          <dd className="border-t border-divider pt-2 text-right text-base font-semibold">
            {formatRupiah(amountDue)}
          </dd>
        </>
      ) : null}
    </dl>
  )
}

/** Picks a signed BAST of the project to send along with the invoice. */
function BastField({
  projectId,
  required,
  canCreate,
  error,
  register,
}: {
  projectId: string
  required: boolean
  /** The plan includes BAST, so one can be made from here. */
  canCreate: boolean
  error?: string
  register: UseFormRegisterReturn
}) {
  const { data: basts } = useQuery(bastsQuery({ project: projectId, status: 'signed' }))
  const none = canCreate && basts !== undefined && basts.length === 0
  return (
    <div className="grid content-start gap-1.5 sm:col-span-2">
      <Label htmlFor="bastId">Lampiran BAST</Label>
      {basts ? (
        // Mounted once the options exist, so the form's value lands on its option.
        <Select id="bastId" aria-invalid={!!error} {...register}>
          <option value="">{required ? 'Pilih BAST…' : 'Tanpa BAST'}</option>
          {basts.map((b) => (
            <option key={b.id} value={b.id}>
              {b.number} · progres {b.progress}% · {formatDate(b.date)}
            </option>
          ))}
        </Select>
      ) : (
        <Select id="bastId" disabled>
          <option>Memuat…</option>
        </Select>
      )}
      <p className="text-[13px] text-faint">
        {required
          ? 'Termin ini perlu BAST yang sudah ditandatangani. '
          : 'Hanya BAST yang sudah ditandatangani. '}
        {none ? (
          <>
            Belum ada di proyek ini.{' '}
            <Link
              to="/bast/baru"
              search={{ proyek: projectId }}
              className="font-medium text-accent-foreground hover:underline"
            >
              Buat BAST
            </Link>
          </>
        ) : null}
      </p>
      <FieldError>{error}</FieldError>
    </div>
  )
}
