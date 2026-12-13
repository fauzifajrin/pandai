import { todayIn } from '@fabrikasi/core/numbering'
import type { QuoteAction } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  Check,
  CopyPlus,
  ExternalLink,
  Eye,
  FolderKanban,
  Link2,
  Mail,
  MessageCircle,
  Pencil,
  ReceiptText,
  RefreshCw,
  Send,
  X,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { CopyButton } from '@/components/copy-button'
import { PageHeader } from '@/components/page-header'
import { PdfLink } from '@/components/pdf-link'
import { TotalsTable } from '@/components/quote-editor'
import { QuoteEmailForm } from '@/components/quote-email-form'
import { QuoteItems } from '@/components/quote-items'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { useCan, useEmailEnabled, useTenant } from '@/lib/me'
import {
  formatDate,
  formatTimestamp,
  formatTimestampDate,
  quoteLinkUrl,
  quoteQuery,
  quoteStatusMeta,
  quoteWhatsappText,
  taxModeLabel,
} from '@/lib/quotes'
import { cn, whatsappUrl } from '@/lib/utils'

export const Route = createFileRoute('/_app/penawaran/$id/')({
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(quoteQuery(params.id)),
  component: QuoteDetailPage,
})

const confirmText: Partial<Record<QuoteAction, string>> = {
  send: 'Kirim penawaran ini? Setelah terkirim, perubahan harus lewat revisi.',
  cancel: 'Batalkan penawaran ini? Penawaran yang dibatalkan tidak bisa diaktifkan lagi.',
  reject: 'Tandai penawaran ini ditolak pelanggan?',
}

function QuoteDetailPage() {
  const { id } = Route.useParams()
  const { data: quote } = useSuspenseQuery(quoteQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const status = quoteStatusMeta(quote.status, quote.validUntil, todayIn())
  const can = useCan()
  const canEdit = can('quotes.edit')

  const transition = useMutation({
    mutationFn: async (action: QuoteAction) =>
      (
        await ok(client.api.quotes[':id'].transition.$post({ param: { id }, json: { action } }))
      ).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(quoteQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['quotes', 'list'] })
      // Accepting the quote of a lead marks that lead won.
      await queryClient.invalidateQueries({ queryKey: ['leads'] })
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

  const link = useMutation({
    mutationFn: async (reset: boolean) =>
      (await ok(client.api.quotes[':id'].link.$post({ param: { id }, json: { reset } }))).json(),
    onSuccess: (updated) => queryClient.setQueryData(quoteQuery(id).queryKey, updated),
  })

  const pending = transition.isPending || revise.isPending || link.isPending
  const run = (action: QuoteAction) => {
    const message = confirmText[action]
    if (message && !window.confirm(message)) return
    transition.mutate(action)
  }
  const error = transition.error?.message ?? revise.error?.message ?? link.error?.message

  const actions: ReactNode[] = [<PdfLink key="pdf" href={`/api/quotes/${id}/pdf`} />]
  if (canEdit && quote.status === 'draft') {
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
        Kirim ke pelanggan
      </Button>,
    )
  }
  if (canEdit && quote.status === 'sent') {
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
  if (quote.status === 'accepted' && (quote.project || (can('projects.edit') && !quote.invoice))) {
    actions.push(
      quote.project ? (
        <Link
          key="project"
          to="/proyek/$id"
          params={{ id: quote.project.id }}
          className={buttonVariants()}
        >
          <FolderKanban aria-hidden="true" />
          Lihat proyek
        </Link>
      ) : (
        <Link
          key="project"
          to="/proyek/baru"
          search={{ quote: id }}
          className={buttonVariants({ variant: 'primary' })}
        >
          Jadikan proyek
          <ArrowRight aria-hidden="true" />
        </Link>
      ),
    )
  }
  if (quote.status === 'accepted' && !quote.project) {
    // The invoice page needs invoices.view, which an estimator doesn't have.
    if (quote.invoice && can('invoices.view')) {
      actions.push(
        <Link
          key="invoice"
          to="/invoice/$id"
          params={{ id: quote.invoice.id }}
          className={buttonVariants()}
        >
          <ReceiptText aria-hidden="true" />
          Lihat invoice
        </Link>,
      )
    } else if (!quote.invoice && can('invoices.edit')) {
      actions.push(
        <Link
          key="invoice"
          to="/invoice/baru"
          search={{ penawaran: id }}
          className={buttonVariants()}
        >
          <ReceiptText aria-hidden="true" />
          Buat invoice
        </Link>,
      )
    }
  }
  if (canEdit && quote.status === 'rejected') {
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

      {quote.status === 'sent' || quote.status === 'accepted' || quote.status === 'rejected' ? (
        <QuoteLinkCard
          quote={quote}
          canEdit={canEdit}
          pending={pending}
          onCreate={() => link.mutate(false)}
          onReset={() => {
            if (
              window.confirm(
                'Ganti link? Link lama tidak bisa dibuka lagi, jadi kirim ulang link baru ke pelanggan.',
              )
            )
              link.mutate(true)
          }}
        />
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
            <QuoteItems items={quote.items} />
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
              {quote.project ? (
                <Field label="Proyek">
                  <Link
                    to="/proyek/$id"
                    params={{ id: quote.project.id }}
                    className="font-medium text-accent-foreground tabular-nums hover:underline"
                  >
                    {quote.project.number}
                  </Link>
                </Field>
              ) : null}
              {quote.customerViewedAt ? (
                <Field label="Dibuka pelanggan">{formatTimestamp(quote.customerViewedAt)}</Field>
              ) : null}
              {quote.decidedAt && (quote.status === 'accepted' || quote.status === 'rejected') ? (
                <Field label={quote.status === 'accepted' ? 'Disetujui' : 'Ditolak'}>
                  <div className="text-foreground">
                    {quote.decidedByName ?? '—'}
                    <span className="text-muted-foreground">
                      {quote.decisionSource === 'customer'
                        ? ' · pelanggan lewat link'
                        : ' · dicatat staf'}
                    </span>
                  </div>
                  <div>{formatTimestamp(quote.decidedAt)}</div>
                  {quote.decisionNote ? (
                    <blockquote className="mt-1 border-l-2 border-divider pl-2 whitespace-pre-line">
                      {quote.decisionNote}
                    </blockquote>
                  ) : null}
                </Field>
              ) : null}
            </dl>
          </Card>

          {quote.revisions.length > 1 ? (
            <Card>
              <CardHeader>
                <CardTitle>Riwayat revisi</CardTitle>
              </CardHeader>
              <ol className="px-2 py-2">
                {quote.revisions.map((r) => {
                  const meta = quoteStatusMeta(r.status, r.validUntil, todayIn())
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

type LinkedQuote = {
  id: string
  number: string
  subject: string
  total: string
  validUntil: string
  attention: string | null
  customerSnapshot: { name: string; phone: string | null; email: string | null }
  link: {
    /** Null for members who can't change quotes: the token lets anyone answer as the customer. */
    token: string | null
    viewCount: number
    lastViewedAt: string | null
    lastEmailedAt: string | null
    lastEmailedTo: string | null
  } | null
}

/** The customer's link: share it, see whether it was opened, or replace it. */
function QuoteLinkCard({
  quote,
  canEdit,
  pending,
  onCreate,
  onReset,
}: {
  quote: LinkedQuote
  canEdit: boolean
  pending: boolean
  onCreate: () => void
  onReset: () => void
}) {
  const org = useTenant()
  const emailEnabled = useEmailEnabled()
  const [emailing, setEmailing] = useState(false)

  if (!quote.link) {
    if (!canEdit) return null
    return (
      <Card className="mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Buat link supaya pelanggan bisa melihat dan menyetujui penawaran ini tanpa login.
        </p>
        <Button size="sm" disabled={pending} onClick={onCreate}>
          <Link2 aria-hidden="true" />
          Buat link pelanggan
        </Button>
      </Card>
    )
  }

  const { token, viewCount, lastViewedAt, lastEmailedAt, lastEmailedTo } = quote.link
  const header = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Link2 className="size-4 text-faint" aria-hidden="true" />
        Link pelanggan
      </h2>
      <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
        <Eye className="size-3.5" aria-hidden="true" />
        {viewCount > 0 && lastViewedAt
          ? `Dibuka ${viewCount}× · terakhir ${formatTimestamp(lastViewedAt)}`
          : 'Belum dibuka pelanggan'}
      </p>
    </div>
  )
  // Members who can't change quotes see whether the customer opened it, not the link.
  if (!token) return <Card className="mb-5 grid gap-3 p-4">{header}</Card>

  const url = quoteLinkUrl(token)
  const message = quoteWhatsappText({
    ...quote,
    customerName: quote.customerSnapshot.name,
    companyName: org?.name ?? '',
    url,
  })

  return (
    <Card className="mb-5 grid gap-3 p-4">
      {header}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          readOnly
          value={url}
          aria-label="Link pelanggan"
          className="min-w-0 flex-1 basis-60 font-mono text-[13px]"
          onFocus={(e) => e.currentTarget.select()}
        />
        <CopyButton text={url} />
        <a
          href={whatsappUrl(message, quote.customerSnapshot.phone)}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ size: 'sm', variant: 'primary' })}
        >
          <MessageCircle aria-hidden="true" />
          Kirim via WhatsApp
        </a>
        {canEdit && emailEnabled && !emailing ? (
          <Button size="sm" onClick={() => setEmailing(true)}>
            <Mail aria-hidden="true" />
            Kirim via email
          </Button>
        ) : null}
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ size: 'sm', variant: 'ghost' })}
        >
          <ExternalLink aria-hidden="true" />
          Lihat
        </a>
        {canEdit && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={onReset}>
            <RefreshCw aria-hidden="true" />
            Ganti link
          </Button>
        )}
      </div>
      {lastEmailedAt && lastEmailedTo ? (
        <p role="status" className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Mail className="size-3.5 flex-none" aria-hidden="true" />
          <span className="min-w-0 break-words">
            Email terkirim ke {lastEmailedTo} · {formatTimestamp(lastEmailedAt)}
          </span>
        </p>
      ) : null}
      {emailing ? (
        <QuoteEmailForm quote={quote} url={url} onDone={() => setEmailing(false)} />
      ) : null}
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
