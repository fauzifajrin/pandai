import { formatQty, formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type { QuoteAction } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Check, CopyPlus, Pencil, Send, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { TotalsTable } from '@/components/quote-editor'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import {
  formatDate,
  formatTimestampDate,
  quoteQuery,
  quoteStatusMeta,
  taxModeLabel,
} from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/penawaran/$id/')({
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(quoteQuery(params.id)),
  component: QuoteDetailPage,
})

const confirmText: Partial<Record<QuoteAction, string>> = {
  cancel: 'Batalkan penawaran ini? Penawaran yang dibatalkan tidak bisa diaktifkan lagi.',
  reject: 'Tandai penawaran ini ditolak pelanggan?',
}

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground'
const td = 'border-b border-divider px-4 py-3 align-top'

function QuoteDetailPage() {
  const { id } = Route.useParams()
  const { data: quote } = useSuspenseQuery(quoteQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const status = quoteStatusMeta(quote.status, quote.validUntil, todayIn())

  const transition = useMutation({
    mutationFn: async (action: QuoteAction) =>
      (
        await ok(client.api.quotes[':id'].transition.$post({ param: { id }, json: { action } }))
      ).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(quoteQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['quotes', 'list'] })
    },
  })

  const revise = useMutation({
    mutationFn: async () =>
      (await ok(client.api.quotes[':id'].revise.$post({ param: { id } }))).json(),
    onSuccess: async (revision) => {
      queryClient.setQueryData(quoteQuery(revision.id).queryKey, revision)
      await queryClient.invalidateQueries({ queryKey: ['quotes'] })
      await navigate({ to: '/penawaran/$id/edit', params: { id: revision.id } })
    },
  })

  const pending = transition.isPending || revise.isPending
  const run = (action: QuoteAction) => {
    const message = confirmText[action]
    if (message && !window.confirm(message)) return
    transition.mutate(action)
  }
  const error = transition.error?.message ?? revise.error?.message

  const actions: ReactNode[] = []
  if (quote.status === 'draft') {
    actions.push(
      <Button key="cancel" variant="ghost" disabled={pending} onClick={() => run('cancel')}>
        Batalkan
      </Button>,
      <Link key="edit" to="/penawaran/$id/edit" params={{ id }} className={buttonVariants()}>
        <Pencil aria-hidden="true" />
        Ubah
      </Link>,
      <Button key="send" variant="primary" disabled={pending} onClick={() => run('send')}>
        <Send aria-hidden="true" />
        Tandai terkirim
      </Button>,
    )
  }
  if (quote.status === 'sent') {
    actions.push(
      <Button key="cancel" variant="ghost" disabled={pending} onClick={() => run('cancel')}>
        Batalkan
      </Button>,
      <Button key="revise" disabled={pending} onClick={() => revise.mutate()}>
        <CopyPlus aria-hidden="true" />
        Buat revisi
      </Button>,
      <Button key="reject" disabled={pending} onClick={() => run('reject')}>
        <X aria-hidden="true" />
        Ditolak
      </Button>,
      <Button key="accept" variant="primary" disabled={pending} onClick={() => run('accept')}>
        <Check aria-hidden="true" />
        Disetujui
      </Button>,
    )
  }
  if (quote.status === 'rejected') {
    actions.push(
      <Button key="revise" variant="primary" disabled={pending} onClick={() => revise.mutate()}>
        <CopyPlus aria-hidden="true" />
        Buat revisi
      </Button>,
    )
  }

  const latest = quote.revisions[0]
  const customer = quote.customerSnapshot

  return (
    <>
      <Breadcrumb items={[{ label: 'Penawaran', to: '/penawaran' }, { label: quote.number }]} />
      <PageHeader
        title={quote.number}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>{quote.subject}</span>
          </span>
        }
        actions={actions.length > 0 ? actions : undefined}
      />

      {error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}

      {quote.status === 'superseded' && latest ? (
        <p className="mb-4 rounded-lg bg-info-bg px-4 py-3 text-sm text-info">
          Penawaran ini sudah direvisi. Versi terbaru:{' '}
          <Link
            to="/penawaran/$id"
            params={{ id: latest.id }}
            className="font-semibold underline underline-offset-2"
          >
            {latest.number}
          </Link>
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Item pekerjaan</CardTitle>
              <span className="text-[13px] text-muted-foreground">
                {taxModeLabel[quote.taxMode]}
              </span>
            </CardHeader>
            <ol className="divide-y divide-divider border-b border-divider sm:hidden">
              {quote.items.map((item) => (
                <li key={item.id} className="px-4 py-3 text-sm">
                  <div className="font-medium">{item.description}</div>
                  {item.details ? (
                    <div className="mt-0.5 text-[13px] whitespace-pre-line text-muted-foreground">
                      {item.details}
                    </div>
                  ) : null}
                  <div className="mt-1 flex items-baseline justify-between gap-3 tabular-nums">
                    <span className="text-[13px] text-muted-foreground">
                      {formatQty(item.qty)} {item.unit} × {formatRupiah(item.unitPrice)}
                      {Number(item.discount) ? ` − ${formatRupiah(item.discount)}` : ''}
                    </span>
                    <span className="whitespace-nowrap">{formatRupiah(item.amount)}</span>
                  </div>
                </li>
              ))}
            </ol>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={cn(th, 'w-10')}>
                      No
                    </th>
                    <th scope="col" className={th}>
                      Uraian
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Qty
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Harga satuan
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Jumlah
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quote.items.map((item, i) => (
                    <tr key={item.id}>
                      <td className={cn(td, 'text-muted-foreground tabular-nums')}>{i + 1}</td>
                      <td className={td}>
                        <div className="font-medium">{item.description}</div>
                        {item.details ? (
                          <div className="mt-0.5 text-[13px] whitespace-pre-line text-muted-foreground">
                            {item.details}
                          </div>
                        ) : null}
                      </td>
                      <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                        {formatQty(item.qty)} {item.unit}
                      </td>
                      <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                        {formatRupiah(item.unitPrice)}
                        {Number(item.discount) ? (
                          <div className="text-xs text-muted-foreground">
                            diskon {formatRupiah(item.discount)}
                          </div>
                        ) : null}
                      </td>
                      <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                        {formatRupiah(item.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-4">
              <TotalsTable totals={quote} taxMode={quote.taxMode} taxRate={quote.taxRate} />
            </div>
          </Card>

          {quote.terms ? (
            <Card>
              <CardHeader>
                <CardTitle>Syarat &amp; ketentuan</CardTitle>
              </CardHeader>
              <p className="px-5 py-4 text-sm whitespace-pre-line text-muted-foreground">
                {quote.terms}
              </p>
            </Card>
          ) : null}
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Detail</CardTitle>
            </CardHeader>
            <dl className="grid gap-3 px-5 py-4 text-sm">
              <Field label="Pelanggan">
                <div className="font-medium text-foreground">{customer.name}</div>
                {quote.attention ? <div>u.p. {quote.attention}</div> : null}
                {customer.address ? (
                  <div className="whitespace-pre-line">{customer.address}</div>
                ) : null}
                {customer.phone ? <div>{customer.phone}</div> : null}
              </Field>
              <Field label="Tanggal">{formatDate(quote.issueDate)}</Field>
              <Field label="Berlaku s.d.">{formatDate(quote.validUntil)}</Field>
              {quote.paymentTerms ? <Field label="Pembayaran">{quote.paymentTerms}</Field> : null}
            </dl>
          </Card>

          {quote.revisions.length > 1 ? (
            <Card>
              <CardHeader>
                <CardTitle>Riwayat revisi</CardTitle>
              </CardHeader>
              <ol className="px-2 py-2">
                {quote.revisions.map((r) => {
                  const meta = quoteStatusMeta(r.status, quote.validUntil, todayIn())
                  const current = r.id === quote.id
                  return (
                    <li key={r.id}>
                      <Link
                        to="/penawaran/$id"
                        params={{ id: r.id }}
                        aria-current={current ? 'page' : undefined}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-md px-3 py-2 text-[13px] hover:bg-hover',
                          current && 'bg-subtle font-medium',
                        )}
                      >
                        <span className="truncate">
                          {r.revision === 0 ? 'Versi awal' : `Revisi ${r.revision}`}
                          <span className="ml-1.5 text-xs font-normal text-faint">
                            {formatTimestampDate(r.createdAt)}
                          </span>
                        </span>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </Link>
                    </li>
                  )
                })}
              </ol>
            </Card>
          ) : null}

          {quote.notes ? (
            <Card>
              <CardHeader>
                <CardTitle>Catatan internal</CardTitle>
              </CardHeader>
              <p className="px-5 py-4 text-sm whitespace-pre-line text-muted-foreground">
                {quote.notes}
              </p>
            </Card>
          ) : null}
        </aside>
      </div>
    </>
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
