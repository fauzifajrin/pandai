import { withholdingLabel } from '@fabrikasi/core/invoicing'
import { formatDecimalInput, formatRupiah } from '@fabrikasi/core/money'
import type { InvoiceStatusChange, TaxInvoiceData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  FileDown,
  FileText,
  MessageCircle,
  Paperclip,
  Pencil,
  Send,
  Stamp,
  Trash2,
  Wallet,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { CopyButton } from '@/components/copy-button'
import { fileUrl } from '@/components/file-upload'
import { InvoiceTotals } from '@/components/invoice-editor'
import { PageHeader } from '@/components/page-header'
import { PdfLink } from '@/components/pdf-link'
import { QuoteItems } from '@/components/quote-items'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { client, ok } from '@/lib/api'
import { type InvoiceDetail, invoiceQuery, invoiceStatusMeta, kindLabel } from '@/lib/invoices'
import { useCan } from '@/lib/me'
import { formatDate, taxModeLabel } from '@/lib/quotes'
import { cn, whatsappUrl } from '@/lib/utils'

export const Route = createFileRoute('/_app/invoice/$id/')({
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(invoiceQuery(params.id)),
  component: InvoiceDetailPage,
})

function InvoiceDetailPage() {
  const { id } = Route.useParams()
  const { data: invoice } = useSuspenseQuery(invoiceQuery(id))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const can = useCan()
  const canEdit = can('invoices.edit')
  const status = invoiceStatusMeta(invoice.displayStatus, invoice.daysOverdue)
  const isOpen = invoice.status === 'sent' || invoice.status === 'partial'
  const unpaid = Number(invoice.paidAmount) === 0

  const update = (next: InvoiceDetail) => {
    queryClient.setQueryData(invoiceQuery(id).queryKey, next)
    return queryClient.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'invoices' && q.queryKey[1] !== 'detail',
    })
  }

  const setStatus = useMutation({
    mutationFn: async (json: InvoiceStatusChange) =>
      (await ok(client.api.invoices[':id'].status.$post({ param: { id }, json }))).json(),
    onSuccess: update,
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.invoices[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['invoices'] })
      // The quote it was made from can be invoiced again.
      if (invoice.quote) {
        await queryClient.invalidateQueries({ queryKey: ['quotes', 'detail', invoice.quote.id] })
      }
      await navigate({ to: '/invoice' })
    },
  })
  const removePayment = useMutation({
    mutationFn: async (paymentId: string) =>
      (
        await ok(
          client.api.invoices[':id'].payments[':paymentId'].$delete({
            param: { id, paymentId },
          }),
        )
      ).json(),
    onSuccess: async (next) => {
      await update(next)
      await queryClient.invalidateQueries({ queryKey: ['cash'] })
    },
  })

  const pending = setStatus.isPending || remove.isPending || removePayment.isPending
  const error = setStatus.error?.message ?? remove.error?.message ?? removePayment.error?.message

  const actions: ReactNode[] = [<PdfLink key="pdf" href={`/api/invoices/${id}/pdf`} />]
  if (canEdit && invoice.status === 'draft') {
    actions.push(
      <Button
        key="delete"
        variant="danger"
        disabled={pending}
        onClick={() => window.confirm('Hapus draft invoice ini?') && remove.mutate()}
      >
        <Trash2 aria-hidden="true" />
        Hapus
      </Button>,
      <Link key="edit" to="/invoice/$id/edit" params={{ id }} className={buttonVariants()}>
        <Pencil aria-hidden="true" />
        Ubah
      </Link>,
      <Button
        key="send"
        variant="primary"
        disabled={pending}
        onClick={() => setStatus.mutate({ action: 'send' })}
      >
        <Send aria-hidden="true" />
        Tandai terkirim
      </Button>,
    )
  }
  if (canEdit && isOpen) {
    if (unpaid) {
      actions.push(
        <Button
          key="cancel"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            const reason = window.prompt('Batalkan invoice ini? Tulis alasannya (opsional).')
            if (reason !== null) setStatus.mutate({ action: 'cancel', reason })
          }}
        >
          Batalkan
        </Button>,
        <Link key="edit" to="/invoice/$id/edit" params={{ id }} className={buttonVariants()}>
          <Pencil aria-hidden="true" />
          Ubah
        </Link>,
      )
    }
    actions.push(
      <Link
        key="pay"
        to="/invoice/$id/bayar"
        params={{ id }}
        className={buttonVariants({ variant: 'primary' })}
      >
        <Wallet aria-hidden="true" />
        Catat pembayaran
      </Link>,
    )
  }

  return (
    <>
      <Breadcrumb items={[{ label: 'Invoice', to: '/invoice' }, { label: invoice.number }]} />
      <PageHeader
        title={invoice.number}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>{invoice.subject}</span>
          </span>
        }
        actions={actions.length > 0 ? actions : undefined}
      />

      {error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}
      {invoice.status === 'cancelled' ? (
        <p className="mb-4 rounded-lg bg-subtle px-4 py-3 text-sm text-muted-foreground">
          Invoice ini dibatalkan{invoice.cancelReason ? `: ${invoice.cancelReason}` : '.'}
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Item tagihan</CardTitle>
              <span className="text-[13px] text-muted-foreground">
                {taxModeLabel[invoice.taxMode].replace(
                  '12%',
                  `${formatDecimalInput(invoice.taxRate)}%`,
                )}
              </span>
            </CardHeader>
            <QuoteItems items={invoice.items} />
            <div className="px-5 py-4">
              <InvoiceTotals
                totals={invoice}
                taxMode={invoice.taxMode}
                taxRate={invoice.taxRate}
                retentionPercent={invoice.retentionPercent}
                retention={invoice.retention}
              />
            </div>
            {invoice.notes ? (
              <div className="border-t border-divider px-5 py-4 text-sm">
                <div className="text-xs font-medium text-muted-foreground">Catatan</div>
                <p className="mt-1 whitespace-pre-line">{invoice.notes}</p>
              </div>
            ) : null}
          </Card>

          <Payments
            invoice={invoice}
            canEdit={canEdit}
            pending={pending}
            onDelete={(paymentId, receipt) =>
              window.confirm(
                `Hapus pembayaran ${receipt}? Kas masuknya ikut terhapus dan nomor kwitansinya tidak dipakai lagi.`,
              ) && removePayment.mutate(paymentId)
            }
          />
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Ringkasan</CardTitle>
            </CardHeader>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 px-5 py-4 text-sm tabular-nums">
              {/* Only an issued invoice bills anything: a draft is a plan, a cancelled one void. */}
              <dt className="text-muted-foreground">
                {invoice.status === 'draft'
                  ? 'Rencana tagihan'
                  : invoice.status === 'cancelled'
                    ? 'Nilai (dibatalkan)'
                    : 'Ditagih'}
              </dt>
              <dd className="text-right">{formatRupiah(invoice.amountDue)}</dd>
              <dt className="text-muted-foreground">Sudah dibayar</dt>
              <dd className="text-right text-ok">{formatRupiah(invoice.paidAmount)}</dd>
              <dt className="border-t border-divider pt-2 font-semibold">Sisa</dt>
              <dd className="border-t border-divider pt-2 text-right text-base font-semibold">
                {invoice.status === 'cancelled' || invoice.status === 'draft'
                  ? '—'
                  : formatRupiah(invoice.balance)}
              </dd>
            </dl>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Detail</CardTitle>
              <Badge>{kindLabel(invoice.kind)}</Badge>
            </CardHeader>
            <dl className="grid gap-3 px-5 py-4 text-sm">
              <Field label="Pelanggan">
                <div className="font-medium text-foreground">{invoice.customer.name}</div>
                {invoice.attention ? <div>u.p. {invoice.attention}</div> : null}
                {invoice.customer.address ? (
                  <div className="whitespace-pre-line">{invoice.customer.address}</div>
                ) : null}
                {invoice.customer.npwp ? <div>NPWP {invoice.customer.npwp}</div> : null}
              </Field>
              <Field label="Tanggal">{formatDate(invoice.issueDate)}</Field>
              <Field label="Jatuh tempo">{formatDate(invoice.dueDate)}</Field>
              {invoice.project ? (
                <Field label="Proyek">
                  <Link
                    to="/proyek/$id"
                    params={{ id: invoice.project.id }}
                    className="font-medium text-accent-foreground tabular-nums hover:underline"
                  >
                    {invoice.project.number}
                  </Link>{' '}
                  · {invoice.project.name}
                  {invoice.term ? (
                    <div>
                      Termin {invoice.term.label} ({formatDecimalInput(invoice.term.percent)}%)
                    </div>
                  ) : null}
                </Field>
              ) : null}
              {invoice.bast ? (
                <Field label="Lampiran BAST">
                  <Link
                    to="/bast/$id"
                    params={{ id: invoice.bast.id }}
                    className="font-medium text-accent-foreground tabular-nums hover:underline"
                  >
                    {invoice.bast.number}
                  </Link>{' '}
                  · progres {invoice.bast.progress}%
                  {invoice.bast.status === 'cancelled' ? ' (dibatalkan)' : ''}
                </Field>
              ) : null}
              {invoice.quote ? (
                <Field label="Penawaran">
                  <Link
                    to="/penawaran/$id"
                    params={{ id: invoice.quote.id }}
                    className="font-medium text-accent-foreground tabular-nums hover:underline"
                  >
                    {invoice.quote.number}
                  </Link>
                </Field>
              ) : null}
            </dl>
          </Card>

          {invoice.taxMode !== 'none' &&
          // A cancelled invoice keeps the card while its faktur still needs cancelling.
          (invoice.status !== 'cancelled' || invoice.taxInvoiceNumber || invoice.taxExportedAt) ? (
            <TaxInvoiceCard invoice={invoice} canEdit={canEdit} onSaved={update} />
          ) : null}

          {invoice.reminder ? <ReminderCard reminder={invoice.reminder} /> : null}
        </aside>
      </div>
    </>
  )
}

function Payments({
  invoice,
  canEdit,
  pending,
  onDelete,
}: {
  invoice: InvoiceDetail
  canEdit: boolean
  pending: boolean
  onDelete: (paymentId: string, receiptNumber: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pembayaran &amp; kwitansi</CardTitle>
      </CardHeader>
      {invoice.payments.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">
          Belum ada pembayaran. Kwitansi terbit otomatis saat pembayaran dicatat.
        </p>
      ) : (
        <ul className="divide-y divide-divider">
          {invoice.payments.map((p) => (
            <li key={p.id} className="px-5 py-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="size-4 text-faint" aria-hidden="true" />
                    <span className="font-medium tabular-nums">{p.receiptNumber}</span>
                    {p.needsEMeterai ? (
                      <Badge tone="warn" title="Kwitansi di atas Rp5 juta perlu e-meterai Rp10.000">
                        <Stamp className="mr-1 size-3" aria-hidden="true" />
                        Perlu e-meterai
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-0.5 text-[13px] text-muted-foreground">
                    {formatDate(p.date)} · masuk ke {p.accountName}
                    {p.reference ? ` · ${p.reference}` : ''}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-semibold">{formatRupiah(p.settled)}</div>
                  {Number(p.withholdingAmount) > 0 ? (
                    <div className="text-[13px] text-muted-foreground">
                      diterima {formatRupiah(p.amount)} + {withholdingLabel[p.withholdingKind]}{' '}
                      {formatRupiah(p.withholdingAmount)}
                    </div>
                  ) : null}
                </div>
              </div>
              <p className="mt-2 rounded-md bg-subtle px-3 py-2 text-[13px] italic">
                Terbilang: {p.terbilang}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]">
                {p.withholdingKind !== 'none' ? (
                  p.withholdingSlip ? (
                    <a
                      href={fileUrl(p.withholdingSlip.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent-foreground hover:underline"
                    >
                      <Paperclip className="size-3.5" aria-hidden="true" />
                      Bukti potong {withholdingLabel[p.withholdingKind]}
                    </a>
                  ) : (
                    <span className="text-warn">Bukti potong belum diunggah</span>
                  )
                ) : null}
                {p.notes ? <span className="text-muted-foreground">{p.notes}</span> : null}
                <a
                  href={`/api/invoices/${invoice.id}/payments/${p.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-accent-foreground hover:underline"
                >
                  <FileDown className="size-3.5" aria-hidden="true" />
                  Kwitansi PDF
                </a>
                {canEdit ? (
                  <Button
                    size="sm"
                    variant="danger"
                    className="ml-auto"
                    disabled={pending}
                    onClick={() => onDelete(p.id, p.receiptNumber)}
                  >
                    <Trash2 aria-hidden="true" />
                    Hapus
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function TaxInvoiceCard({
  invoice,
  canEdit,
  onSaved,
}: {
  invoice: InvoiceDetail
  canEdit: boolean
  onSaved: (next: InvoiceDetail) => Promise<unknown>
}) {
  const [editing, setEditing] = useState(false)
  const [number, setNumber] = useState(invoice.taxInvoiceNumber ?? '')
  const [date, setDate] = useState(invoice.taxInvoiceDate ?? invoice.issueDate)
  const save = useMutation({
    mutationFn: async (json: TaxInvoiceData) =>
      (
        await ok(
          client.api.invoices[':id']['tax-invoice'].$put({ param: { id: invoice.id }, json }),
        )
      ).json(),
    onSuccess: async (next) => {
      await onSaved(next)
      setEditing(false)
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Faktur pajak</CardTitle>
        {canEdit && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            {invoice.taxInvoiceNumber ? 'Ubah' : 'Isi nomor'}
          </Button>
        ) : null}
      </CardHeader>
      {editing ? (
        <form
          className="grid gap-3 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate({ taxInvoiceNumber: number.trim() || null, taxInvoiceDate: date || null })
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="taxInvoiceNumber">Nomor faktur (NSFP)</Label>
            <Input
              id="taxInvoiceNumber"
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="taxInvoiceDate">Tanggal faktur</Label>
            <Input
              id="taxInvoiceDate"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          {save.error ? <p className="text-[13px] text-err">{save.error.message}</p> : null}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Batal
            </Button>
            <Button size="sm" type="submit" variant="primary" disabled={save.isPending}>
              Simpan
            </Button>
          </div>
        </form>
      ) : (
        <div className="px-5 py-4 text-sm">
          {invoice.taxInvoiceNumber ? (
            <>
              <div className="font-medium tabular-nums">{invoice.taxInvoiceNumber}</div>
              {invoice.taxInvoiceDate ? (
                <div className="text-muted-foreground">{formatDate(invoice.taxInvoiceDate)}</div>
              ) : null}
            </>
          ) : (
            <p className="text-muted-foreground">
              Buat faktur di Coretax, lalu catat nomornya di sini setelah disetujui. Batas unggah
              tanggal 20 bulan berikutnya.
            </p>
          )}
          {invoice.customer.pkp ? (
            <p
              className={cn('mt-2 text-[13px]', invoice.customer.npwp ? 'text-faint' : 'text-warn')}
            >
              Pelanggan PKP:{' '}
              {invoice.customer.npwp
                ? `faktur atas NPWP ${invoice.customer.npwp}.`
                : 'NPWP pelanggan belum diisi di data pelanggan.'}
            </p>
          ) : null}
        </div>
      )}
    </Card>
  )
}

function ReminderCard({ reminder }: { reminder: { phone: string | null; text: string } }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pengingat ke customer</CardTitle>
      </CardHeader>
      <div className="grid gap-3 px-5 py-4">
        <p className="max-h-48 overflow-y-auto rounded-md bg-subtle px-3 py-2 text-[13px] whitespace-pre-line">
          {reminder.text}
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={whatsappUrl(reminder.text, reminder.phone)}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ size: 'sm', variant: 'primary' })}
          >
            <MessageCircle aria-hidden="true" />
            Kirim lewat WhatsApp
          </a>
          <CopyButton text={reminder.text} label="Salin pesan" />
        </div>
        {!reminder.phone ? (
          <p className="text-xs text-faint">
            Nomor HP customer belum diisi, jadi pilih kontaknya di WhatsApp.
          </p>
        ) : null}
      </div>
    </Card>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="mt-0.5 text-muted-foreground">{children}</dd>
    </div>
  )
}
