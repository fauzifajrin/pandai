import { formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Ban, Check, CircleCheck, CircleX, Clock, type LucideIcon, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { Field } from '@/components/form-field'
import { Logo } from '@/components/logo'
import { PdfLink } from '@/components/pdf-link'
import { TotalsTable } from '@/components/quote-editor'
import { QuoteItems } from '@/components/quote-items'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { formatDate, formatTimestamp, quoteStatusMeta } from '@/lib/quotes'
import { cn, initials } from '@/lib/utils'

/** Loaded once per visit: every fetch counts as the customer opening the quote. */
const publicQuoteQuery = (token: string) =>
  queryOptions({
    queryKey: ['public-quote', token],
    queryFn: async () =>
      (await ok(client.api.public.quotes[':token'].$get({ param: { token } }))).json(),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  })

export const Route = createFileRoute('/p/$token')({
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(publicQuoteQuery(params.token)),
  component: PublicQuotePage,
})

type View = ReturnType<typeof useView>
type Ready = Extract<View, { state: 'ready' }>
type Company = Ready['company']
type PublicQuote = Ready['quote']

function useView() {
  const { token } = Route.useParams()
  return useSuspenseQuery(publicQuoteQuery(token)).data
}

function useDocumentTitle(title: string) {
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => {
      document.title = previous
    }
  }, [title])
}

function PublicQuotePage() {
  const view = useView()

  if (view.state === 'invalid') {
    return (
      <Notice title="Link tidak berlaku" header={<Logo />}>
        Link ini salah atau sudah diganti. Minta link terbaru ke pengirim penawaran.
      </Notice>
    )
  }
  if (view.state === 'unavailable') {
    return (
      <Notice title="Penawaran sedang diperbarui" header={<CompanyMark company={view.company} />}>
        {view.company.name} sedang menyiapkan versi terbaru penawaran ini. Buka link yang sama lagi
        nanti.
      </Notice>
    )
  }
  return <QuoteDocument company={view.company} quote={view.quote} />
}

function Notice({
  title,
  header,
  children,
}: {
  title: string
  header: ReactNode
  children: ReactNode
}) {
  useDocumentTitle(title)
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 flex justify-center">{header}</div>
        <Card className="p-6">
          <h1 className="text-xl font-semibold tracking-[-0.02em]">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{children}</p>
        </Card>
      </div>
    </div>
  )
}

function CompanyMark({ company }: { company: Company }) {
  const { token } = Route.useParams()
  return (
    <div className="flex min-w-0 items-center gap-3">
      {company.logoVersion ? (
        <img
          src={`/api/public/quotes/${encodeURIComponent(token)}/logo?v=${company.logoVersion}`}
          alt=""
          className="size-10 flex-none rounded-lg object-contain"
        />
      ) : (
        <span className="flex size-10 flex-none items-center justify-center rounded-lg bg-foreground text-sm font-bold text-white">
          {initials(company.name)}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold">{company.name}</span>
        {company.tagline ? (
          <span className="block truncate text-[13px] text-muted-foreground">
            {company.tagline}
          </span>
        ) : null}
      </span>
    </div>
  )
}

const contactLine = (company: Company) =>
  [company.contact, company.email, company.website].filter(Boolean).join(' · ')

function QuoteDocument({ company, quote }: { company: Company; quote: PublicQuote }) {
  const { token } = Route.useParams()
  useDocumentTitle(`Penawaran ${quote.number} · ${company.name}`)
  const status = quoteStatusMeta(quote.status, quote.validUntil, todayIn())
  const canRespond = quote.status === 'sent' && !quote.expired
  const contact = contactLine(company)

  return (
    <div className="min-h-dvh bg-background">
      <main className="mx-auto grid w-full max-w-[880px] gap-5 px-4 py-6 sm:px-6 sm:py-10">
        <StatusBanner company={company} quote={quote} />

        <Card className="overflow-hidden">
          <header className="flex flex-col gap-3 border-b border-divider px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-8">
            <CompanyMark company={company} />
            {company.address || contact ? (
              <div className="text-[13px] text-muted-foreground sm:max-w-[300px] sm:text-right">
                {company.address ? (
                  <div className="whitespace-pre-line">{company.address}</div>
                ) : null}
                {contact ? <div>{contact}</div> : null}
              </div>
            ) : null}
          </header>

          <div className="grid gap-6 px-5 py-6 sm:px-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-medium tracking-wide text-faint uppercase">
                  Penawaran harga
                </p>
                <h1 className="mt-1 flex flex-wrap items-center gap-2 text-xl font-semibold tracking-[-0.02em] sm:text-2xl">
                  <span className="break-all">{quote.number}</span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">{quote.subject}</p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs text-faint">Total</p>
                <p className="text-xl font-semibold tabular-nums sm:text-2xl">
                  {formatRupiah(quote.total)}
                </p>
                <PdfLink
                  href={`/api/public/quotes/${encodeURIComponent(token)}/pdf`}
                  label="Unduh PDF"
                  size="sm"
                  className="mt-2 mr-2"
                />
                {canRespond ? (
                  <a
                    href="#tanggapan"
                    className={buttonVariants({
                      variant: 'primary',
                      size: 'sm',
                      className: 'mt-2',
                    })}
                  >
                    Tanggapi penawaran
                  </a>
                ) : null}
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <Meta label="Kepada" className="col-span-2 sm:col-span-1">
                <div className="font-medium text-foreground">{quote.customer.name}</div>
                {quote.attention ? <div>u.p. {quote.attention}</div> : null}
                {quote.customer.address ? (
                  <div className="whitespace-pre-line">{quote.customer.address}</div>
                ) : null}
              </Meta>
              <Meta label="Tanggal">{formatDate(quote.issueDate)}</Meta>
              <Meta label="Berlaku s.d.">{formatDate(quote.validUntil)}</Meta>
              {quote.paymentTerms ? (
                <Meta label="Pembayaran" className="col-span-2 sm:col-span-3">
                  {quote.paymentTerms}
                </Meta>
              ) : null}
            </dl>
          </div>

          <div className="border-t border-divider">
            <QuoteItems items={quote.items} wide />
            <div className="px-5 py-4 sm:px-8">
              <TotalsTable totals={quote} taxMode={quote.taxMode} taxRate={quote.taxRate} />
            </div>
          </div>

          {quote.terms ? (
            <section className="border-t border-divider px-5 py-5 sm:px-8">
              <h2 className="text-sm font-semibold">Syarat &amp; ketentuan</h2>
              <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">
                {quote.terms}
              </p>
            </section>
          ) : null}

          <section className="border-t border-divider px-5 py-5 text-sm sm:px-8">
            <p className="text-muted-foreground">Hormat kami,</p>
            <p className="mt-1 font-medium">{company.name}</p>
            {company.signerName ? (
              <p className="mt-6 font-medium">
                {company.signerName}
                {company.signerTitle ? (
                  <span className="block text-[13px] font-normal text-muted-foreground">
                    {company.signerTitle}
                  </span>
                ) : null}
              </p>
            ) : null}
          </section>
        </Card>

        {canRespond ? <ResponseCard company={company} quote={quote} /> : null}

        <footer className="flex items-center justify-center gap-1.5 py-2 text-xs text-faint">
          Dikirim lewat <span className="font-semibold text-muted-foreground">Fabrikasi</span>
        </footer>
      </main>
    </div>
  )
}

function Meta({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={className}>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="mt-0.5 text-muted-foreground">{children}</dd>
    </div>
  )
}

const banners: Record<
  'accepted' | 'rejected' | 'cancelled' | 'expired',
  { icon: LucideIcon; title: string; className: string }
> = {
  accepted: { icon: CircleCheck, title: 'Penawaran disetujui', className: 'bg-ok-bg text-ok' },
  rejected: { icon: CircleX, title: 'Penawaran ditolak', className: 'bg-err-bg text-err' },
  cancelled: { icon: Ban, title: 'Penawaran dibatalkan', className: 'bg-neutral-bg text-neutral' },
  expired: { icon: Clock, title: 'Masa berlaku sudah lewat', className: 'bg-warn-bg text-warn' },
}

function StatusBanner({ company, quote }: { company: Company; quote: PublicQuote }) {
  const kind = quote.expired
    ? 'expired'
    : quote.status === 'accepted' || quote.status === 'rejected' || quote.status === 'cancelled'
      ? quote.status
      : null
  if (!kind) return null

  const decided =
    quote.decidedAt &&
    `${quote.decidedByName ? ` oleh ${quote.decidedByName}` : ''} pada ${formatTimestamp(quote.decidedAt)}`
  const text = {
    accepted: `Disetujui${decided ?? ''}. Terima kasih, ${company.name} akan segera menghubungi Anda.`,
    rejected: `Ditolak${decided ?? ''}. Kalau ingin membahas ulang, silakan hubungi ${company.name}.`,
    cancelled: `${company.name} sudah membatalkan penawaran ini.`,
    expired: `Penawaran ini berlaku sampai ${formatDate(quote.validUntil)}. Hubungi ${company.name} untuk penawaran terbaru.`,
  }[kind]
  const { icon: Icon, title, className } = banners[kind]

  return (
    <div role="status" className={cn('flex gap-3 rounded-xl px-4 py-3.5 text-sm', className)}>
      <Icon className="mt-0.5 size-[18px] flex-none" aria-hidden="true" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5 opacity-90">{text}</p>
      </div>
    </div>
  )
}

function ResponseCard({ company, quote }: { company: Company; quote: PublicQuote }) {
  const { token } = Route.useParams()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'accept' | 'reject' | null>(null)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')

  const decide = useMutation({
    mutationFn: async (decision: 'accept' | 'reject') =>
      (
        await ok(
          client.api.public.quotes[':token'].decision.$post({
            param: { token },
            json: { decision, revision: quote.revision, name, note },
          }),
        )
      ).json(),
    onSuccess: (view) => {
      queryClient.setQueryData(publicQuoteQuery(token).queryKey, view)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (mode) decide.mutate(mode)
  }

  return (
    <Card id="tanggapan" className="scroll-mt-6 p-5 sm:p-6">
      <h2 className="text-[15px] font-semibold">Tanggapan Anda</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Setujui penawaran ini, atau tolak dan beri tahu alasannya. Tanggapan Anda langsung diterima{' '}
        {company.name}.
      </p>

      {mode === null ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button variant="primary" onClick={() => setMode('accept')}>
            <Check aria-hidden="true" />
            Setujui penawaran
          </Button>
          <Button onClick={() => setMode('reject')}>
            <X aria-hidden="true" />
            Tolak
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 grid gap-4">
          <p
            className={cn(
              'rounded-lg px-3 py-2 text-sm font-medium',
              mode === 'accept' ? 'bg-ok-bg text-ok' : 'bg-err-bg text-err',
            )}
          >
            {mode === 'accept'
              ? `Anda akan menyetujui penawaran ${quote.number} senilai ${formatRupiah(quote.total)}.`
              : `Anda akan menolak penawaran ${quote.number}.`}
          </p>
          <Field
            id="decision-name"
            label="Nama dan jabatan Anda"
            hint={`Dicatat sebagai pihak yang ${mode === 'accept' ? 'menyetujui' : 'menolak'}.`}
          >
            <Input
              id="decision-name"
              required
              minLength={2}
              maxLength={120}
              autoComplete="name"
              placeholder="mis. Budi Santoso, Purchasing"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </Field>
          <Field
            id="decision-note"
            label={mode === 'accept' ? 'Catatan (opsional)' : 'Alasan (opsional)'}
          >
            <Textarea
              id="decision-note"
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === 'accept'
                  ? 'mis. jadwal pemasangan yang diinginkan'
                  : 'mis. harga di atas anggaran'
              }
            />
          </Field>
          {decide.error ? (
            <p role="alert" className="rounded-lg bg-err-bg px-3 py-2 text-sm text-err">
              {decide.error.message}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              disabled={decide.isPending}
              onClick={() => {
                setMode(null)
                decide.reset()
              }}
            >
              Batal
            </Button>
            <Button type="submit" variant="primary" disabled={decide.isPending}>
              {decide.isPending
                ? 'Mengirim…'
                : mode === 'accept'
                  ? 'Konfirmasi setuju'
                  : 'Kirim penolakan'}
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}
