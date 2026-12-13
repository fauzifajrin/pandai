import { calculateTotals, formatDecimalInput, formatRupiah } from '@fabrikasi/core/money'
import { type QuoteData, type QuoteInput, quoteInput, taxModes } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { type UseFormReturn, useForm, useWatch } from 'react-hook-form'
import { LineItemsCard, type LineItemsForm, lineNumbers } from '@/components/line-items'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError, Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { useCan } from '@/lib/me'
import { taxModeLabel } from '@/lib/quotes'

export { emptyItem } from '@/components/line-items'

export function QuoteEditor({
  defaultValues,
  newCustomerName,
  lockedCustomerName,
  taxRate,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancel,
}: {
  defaultValues: QuoteInput
  /** A customer named elsewhere (by the assistant) who isn't in the list yet. */
  newCustomerName?: string
  /** Set on a revision: it keeps the customer of the quote it revises. */
  lockedCustomerName?: string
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
  // A customer added inline is selected once it shows up in the list.
  const [justAdded, setJustAdded] = useState<string | null>(null)
  useEffect(() => {
    if (justAdded && customers.some((c) => c.id === justAdded)) {
      form.setValue('customerId', justAdded, { shouldDirty: true, shouldValidate: true })
      setJustAdded(null)
    }
  }, [customers, justAdded, form])
  const items = useWatch({ control: form.control, name: 'items' })
  const taxMode = useWatch({ control: form.control, name: 'taxMode' })

  const totals = useMemo(
    () => calculateTotals(lineNumbers(items), { mode: taxMode, rate: taxRate }),
    [items, taxMode, taxRate],
  )

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 gap-6">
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
            {lockedCustomerName !== undefined ? (
              <>
                <Input id="customerId" value={lockedCustomerName} readOnly className="bg-subtle" />
                <p className="text-muted-foreground text-sm">
                  Revisi tetap untuk customer yang sama.
                </p>
              </>
            ) : (
              <>
                <Select
                  id="customerId"
                  aria-invalid={!!errors.customerId}
                  {...form.register('customerId', {
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                      // Fill Up. with the customer's PIC unless one was typed by hand.
                      const attention = form.getValues('attention') ?? ''
                      const typed =
                        attention !== '' && !customers.some((c) => c.contactName === attention)
                      const next = customers.find((c) => c.id === e.target.value)
                      if (!typed) form.setValue('attention', next?.contactName ?? '')
                    },
                  })}
                >
                  <option value="">Pilih customer…</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <FieldError>{errors.customerId?.message}</FieldError>
                <QuickCustomer
                  empty={customers.length === 0}
                  suggestedName={newCustomerName}
                  onAdded={setJustAdded}
                />
              </>
            )}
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

      <LineItemsCard form={form as unknown as UseFormReturn<LineItemsForm>}>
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
      </LineItemsCard>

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

/** Adds a customer without leaving the quote: name and WhatsApp number are enough. */
function QuickCustomer({
  empty,
  suggestedName,
  onAdded,
}: {
  empty: boolean
  /** Opens the form with this name filled in. */
  suggestedName?: string
  onAdded: (id: string) => void
}) {
  const canAdd = useCan()('customers.edit')
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(Boolean(suggestedName))
  const [name, setName] = useState(suggestedName ?? '')
  const [phone, setPhone] = useState('')
  const add = useMutation({
    mutationFn: async () =>
      (await ok(client.api.customers.$post({ json: { name: name.trim(), phone } }))).json(),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: customersQuery.queryKey })
      onAdded(created.id)
      setOpen(false)
      setName('')
      setPhone('')
    },
  })

  if (!canAdd) {
    if (suggestedName) {
      return (
        <p className="text-[13px] text-muted-foreground">
          {suggestedName} belum terdaftar sebagai pelanggan.
        </p>
      )
    }
    return empty ? <p className="text-[13px] text-muted-foreground">Belum ada pelanggan.</p> : null
  }
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
        {empty ? 'Belum ada pelanggan.' : null}
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1 font-medium text-accent-foreground hover:underline"
          onClick={() => setOpen(true)}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Pelanggan baru
        </button>
      </div>
    )
  }
  const canSubmit = name.trim() !== '' && !add.isPending
  // These fields sit inside the quote's form: Enter (or a phone's Go key) adds the
  // customer instead of submitting, and so saving, the whole quote.
  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (canSubmit) add.mutate()
  }
  return (
    <div className="grid gap-2 rounded-lg border border-divider bg-subtle/60 p-3">
      {suggestedName ? (
        <p className="text-[13px] text-muted-foreground">
          Pelanggan dari chat belum terdaftar. Cek namanya, lalu klik{' '}
          <strong className="font-medium text-foreground">Tambah</strong>.
        </p>
      ) : null}
      <Input
        aria-label="Nama pelanggan baru"
        placeholder="Nama pelanggan, misal PT Baja Makmur"
        // Not when the page opens with it, which would scroll and pop a phone's keyboard.
        autoFocus={!suggestedName}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={onEnter}
      />
      <Input
        aria-label="Telepon / WhatsApp pelanggan baru"
        placeholder="Telepon / WhatsApp (opsional)"
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        onKeyDown={onEnter}
      />
      {add.error ? <p className="text-[13px] text-err">{add.error.message}</p> : null}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Batal
        </Button>
        <Button size="sm" variant="primary" disabled={!canSubmit} onClick={() => add.mutate()}>
          {add.isPending ? 'Menyimpan…' : 'Tambah'}
        </Button>
      </div>
      <p className="text-[12px] text-faint">
        Alamat, NPWP dan status PKP bisa dilengkapi di Pelanggan.
      </p>
    </div>
  )
}
