import {
  eMeteraiThreshold,
  needsEMeterai,
  terbilang,
  type WithholdingKind,
  withholdingAmount,
  withholdingBase,
  withholdingKinds,
  withholdingLabel,
} from '@fabrikasi/core/invoicing'
import {
  exceeds,
  formatDecimalInput,
  formatRupiah,
  parseDecimalInput,
  sumDecimals,
} from '@fabrikasi/core/money'
import { type InvoicePaymentData, invoicePaymentInput } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Stamp } from 'lucide-react'
import { useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { Choices } from '@/components/cash-transaction-form'
import { FileAttachment, type UploadedFile } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { invoiceQuery, paymentDefaultsQuery } from '@/lib/invoices'
import { requireCan } from '@/lib/me'

export const Route = createFileRoute('/_app/invoice/$id/bayar')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'invoices.edit'),
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([
      queryClient.ensureQueryData(invoiceQuery(params.id)),
      queryClient.ensureQueryData(paymentDefaultsQuery(params.id)),
    ]),
  component: PaymentPage,
})

/** Parsed number from a field, or '0'. */
const value = (text: string) => parseDecimalInput(text) ?? '0'
const shown = (amount: string) => formatDecimalInput(amount)

function PaymentPage() {
  const { id } = Route.useParams()
  const { data: invoice } = useSuspenseQuery(invoiceQuery(id))
  const { data: defaults } = useSuspenseQuery(paymentDefaultsQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [date, setDate] = useState(defaults.today)
  const [accountId, setAccountId] = useState(defaults.accounts[0]?.id ?? '')
  const [settled, setSettled] = useState(shown(defaults.balance))
  const [kind, setKind] = useState<WithholdingKind>('none')
  const [rate, setRate] = useState('')
  const [base, setBase] = useState('')
  const [withheld, setWithheld] = useState('')
  const [slip, setSlip] = useState<UploadedFile | null>(null)
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  /** Recomputes the base and the tax from the settled amount and rate. */
  function recalc(next: { settled?: string; kind?: WithholdingKind; rate?: string }) {
    const k = next.kind ?? kind
    if (k === 'none') return
    const b = withholdingBase(value(next.settled ?? settled), invoice)
    const r = next.rate ?? rate
    setBase(shown(b))
    setWithheld(r ? shown(withholdingAmount(b, value(r))) : '')
  }

  const tax = kind === 'none' ? '0' : value(withheld)
  const received = sumDecimals([value(settled), `-${tax}`])
  const tooMuch = exceeds(value(settled), defaults.balance)

  const save = useMutation({
    mutationFn: async (json: InvoicePaymentData) =>
      (await ok(client.api.invoices[':id'].payments.$post({ param: { id }, json }))).json(),
    onSuccess: async (next) => {
      queryClient.setQueryData(invoiceQuery(id).queryKey, next)
      await queryClient.invalidateQueries({
        predicate: (q) =>
          q.queryKey[0] === 'cash' || (q.queryKey[0] === 'invoices' && q.queryKey[1] !== 'detail'),
      })
      await navigate({ to: '/invoice/$id', params: { id } })
    },
  })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const parsed = invoicePaymentInput.safeParse({
      date,
      accountId,
      amount: received,
      withholdingKind: kind,
      withholdingRate: rate || '0',
      withholdingBase: base || '0',
      withholdingAmount: withheld || '0',
      withholdingSlipFileId: slip?.id ?? null,
      reference,
      notes,
    })
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])))
      return
    }
    setErrors({})
    save.mutate(parsed.data)
  }

  const noRate =
    kind === 'pph4_2' && !defaults.rates.pph4_2
      ? 'Isi kualifikasi SBU di Pengaturan › Dokumen supaya tarifnya terisi otomatis.'
      : undefined

  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Invoice', to: '/invoice' },
          { label: invoice.number, to: '/invoice/$id', params: { id } },
          { label: 'Catat pembayaran' },
        ]}
      />
      <PageHeader
        title="Catat pembayaran"
        description={`${invoice.number} · ${invoice.customer.name}`}
      />

      <form noValidate onSubmit={submit} className="grid max-w-[720px] gap-5">
        {save.error ? (
          <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
            {save.error.message}
          </p>
        ) : null}

        <Card className="grid gap-5 p-5">
          <div className="flex items-baseline justify-between gap-3 rounded-lg bg-subtle px-4 py-3">
            <span className="text-sm text-muted-foreground">
              Sisa tagihan{invoice.taxMode !== 'none' ? ' (termasuk PPN)' : ''}
            </span>
            <span className="text-lg font-semibold tabular-nums">
              {formatRupiah(defaults.balance)}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="date" label="Tanggal terima" error={errors.date}>
              <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field
              id="settled"
              label="Nilai yang dilunasi"
              hint="Termasuk PPh yang dipotong customer."
              error={tooMuch ? 'Melebihi sisa tagihan' : errors.amount}
            >
              <Input
                id="settled"
                inputMode="decimal"
                className="text-right tabular-nums"
                value={settled}
                onChange={(e) => {
                  setSettled(e.target.value)
                  recalc({ settled: e.target.value })
                }}
                onBlur={() => setSettled(shown(value(settled)))}
              />
            </Field>
          </div>

          {defaults.accounts.length > 0 ? (
            <Choices
              name="accountId"
              legend="Masuk ke rekening"
              options={defaults.accounts.map((a) => a.id)}
              labels={Object.fromEntries(defaults.accounts.map((a) => [a.id, a.name]))}
              value={accountId}
              onChange={setAccountId}
            />
          ) : (
            <p className="text-sm text-err">
              Belum ada akun kas atau bank.{' '}
              <Link to="/kas/akun" className="font-medium underline">
                Tambah akun dulu
              </Link>
              .
            </p>
          )}

          <Choices
            name="withholdingKind"
            legend="Pajak dipotong customer"
            options={withholdingKinds}
            labels={withholdingLabel}
            value={kind}
            onChange={(k) => {
              setKind(k)
              const r = k === 'none' ? '' : shown(defaults.rates[k]?.rate ?? '0')
              setRate(k === 'none' || !defaults.rates[k] ? '' : r)
              recalc({ kind: k, rate: k === 'none' || !defaults.rates[k] ? '' : r })
            }}
          />

          {kind !== 'none' ? (
            <div className="grid gap-4 rounded-lg border border-divider p-4 sm:grid-cols-3">
              <Field id="withholdingBase" label="DPP (tanpa PPN)">
                <Input
                  id="withholdingBase"
                  inputMode="decimal"
                  className="text-right tabular-nums"
                  value={base}
                  onChange={(e) => {
                    setBase(e.target.value)
                    if (rate)
                      setWithheld(shown(withholdingAmount(value(e.target.value), value(rate))))
                  }}
                />
              </Field>
              <Field
                id="withholdingRate"
                label="Tarif (%)"
                hint={defaults.rates[kind] ? `${defaults.rates[kind]?.basis}` : undefined}
                error={noRate}
              >
                <Input
                  id="withholdingRate"
                  inputMode="decimal"
                  className="text-right tabular-nums"
                  value={rate}
                  onChange={(e) => {
                    setRate(e.target.value)
                    recalc({ rate: e.target.value })
                  }}
                />
              </Field>
              <Field id="withholdingAmount" label="PPh dipotong" error={errors.withholdingAmount}>
                <Input
                  id="withholdingAmount"
                  inputMode="decimal"
                  className="text-right tabular-nums"
                  value={withheld}
                  onChange={(e) => setWithheld(e.target.value)}
                  onBlur={() => setWithheld(shown(value(withheld)))}
                />
              </Field>
              <div className="grid gap-1.5 sm:col-span-3">
                <span className="text-[13px] font-medium text-muted-foreground">Bukti potong</span>
                <FileAttachment
                  kind="withholding_slip"
                  value={slip}
                  onChange={setSlip}
                  emptyLabel="Unggah bukti potong"
                />
                <p className="text-[13px] text-faint">
                  PDF atau foto. Bisa diunggah belakangan kalau belum diterima.
                </p>
              </div>
            </div>
          ) : null}

          <div className="flex items-baseline justify-between gap-3 border-t border-divider pt-4">
            <span className="text-sm font-medium">Uang diterima di rekening</span>
            <span className="text-lg font-semibold text-ok tabular-nums">
              {formatRupiah(received)}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="reference" label="No. referensi (opsional)">
              <Input
                id="reference"
                placeholder="No. transfer / giro"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>
            <Field id="notes" label="Catatan (opsional)">
              <Input id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>

          <div className="rounded-lg bg-info-bg px-4 py-3 text-[13px] text-info">
            Kwitansi terbit otomatis untuk {formatRupiah(value(settled))} (
            {terbilang(value(settled)).toLowerCase()}).
            {needsEMeterai(value(settled)) ? (
              <span className="mt-1 flex items-center gap-1.5 font-medium">
                <Stamp className="size-3.5" aria-hidden="true" />
                Di atas {formatRupiah(eMeteraiThreshold)}, kwitansi perlu e-meterai Rp10.000.
              </span>
            ) : null}
          </div>
        </Card>

        <div className="flex flex-wrap justify-end gap-2">
          <Link to="/invoice/$id" params={{ id }} className={buttonVariants()}>
            Batal
          </Link>
          <Button
            type="submit"
            variant="primary"
            disabled={save.isPending || tooMuch || !accountId}
          >
            {save.isPending ? 'Menyimpan…' : 'Simpan pembayaran'}
          </Button>
        </div>
      </form>
    </>
  )
}
