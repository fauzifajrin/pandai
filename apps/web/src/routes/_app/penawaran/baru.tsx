import { addDays } from '@fabrikasi/core/numbering'
import type { QuoteData } from '@fabrikasi/core/schemas'
import { sampleQuotes } from '@fabrikasi/core/setup'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { emptyItem, QuoteEditor } from '@/components/quote-editor'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { draftIdPattern, readQuoteDraft } from '@/lib/assistant'
import { customersQuery } from '@/lib/customers'
import { leadQuery } from '@/lib/leads'
import { requireCan } from '@/lib/me'
import { quoteDefaultsQuery, quoteQuery } from '@/lib/quotes'

export const Route = createFileRoute('/_app/penawaran/baru')({
  // `contoh`: start from the sample quote of the tenant's main kind of job.
  // `draft`: start from a quote the assistant prepared in the chat.
  validateSearch: (
    search: Record<string, unknown>,
  ): { contoh?: boolean; lead?: string; draft?: string } => ({
    ...(search.contoh === true || search.contoh === 'true' ? { contoh: true } : {}),
    ...(typeof search.lead === 'string' && /^[0-9a-f-]{36}$/.test(search.lead)
      ? { lead: search.lead }
      : {}),
    ...(typeof search.draft === 'string' && draftIdPattern.test(search.draft)
      ? { draft: search.draft }
      : {}),
  }),
  loaderDeps: ({ search }) => ({ lead: search.lead }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'quotes.edit'),
  loader: ({ context: { queryClient }, deps }) =>
    Promise.all([
      queryClient.ensureQueryData(quoteDefaultsQuery),
      queryClient.ensureQueryData(customersQuery),
      deps.lead ? queryClient.ensureQueryData(leadQuery(deps.lead)) : null,
    ]),
  component: NewQuotePage,
})

function NewQuotePage() {
  const { contoh, lead: leadId, draft: draftId } = Route.useSearch()
  const { data: defaults } = useSuspenseQuery(quoteDefaultsQuery)
  const lead = useQuery({ ...leadQuery(leadId ?? ''), enabled: !!leadId }).data
  const { data: customers } = useSuspenseQuery(customersQuery)
  const draft = useMemo(() => {
    const found = draftId ? readQuoteDraft(draftId) : null
    // A customer removed since the chat is picked again in the form.
    if (found && !customers.some((c) => c.id === found.customerId)) found.customerId = ''
    return found
  }, [draftId, customers])
  const sample = contoh && !draft ? sampleQuotes[defaults.mainJobKind ?? 'other'] : null
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const create = useMutation({
    mutationFn: async (json: QuoteData) =>
      (await ok(client.api.quotes.$post({ json, query: leadId ? { lead: leadId } : {} }))).json(),
    onSuccess: async (quote) => {
      queryClient.setQueryData(quoteQuery(quote.id).queryKey, quote)
      await queryClient.invalidateQueries({ queryKey: ['quotes', 'list'] })
      if (leadId) await queryClient.invalidateQueries({ queryKey: ['leads'] })
      await navigate({ to: '/penawaran/$id', params: { id: quote.id } })
    },
  })

  return (
    <>
      <Breadcrumb items={[{ label: 'Penawaran', to: '/penawaran' }, { label: 'Baru' }]} />
      <PageHeader title="Penawaran baru" description="Nomor dibuat otomatis saat disimpan." />
      {lead ? (
        <p className="mb-5 rounded-lg border border-info/20 bg-info-bg px-4 py-3 text-sm text-info">
          Penawaran untuk lead{' '}
          <strong className="font-semibold">{lead.company ?? lead.name}</strong>. Setelah disimpan,
          lead pindah ke tahap Penawaran, dan jadi Menang saat penawaran disetujui.
        </p>
      ) : null}
      {draft ? (
        <p className="mb-5 flex gap-2 rounded-lg border border-info/20 bg-info-bg px-4 py-3 text-sm text-info">
          <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Diisi oleh Asisten dari chat. Cek pelanggan, uraian, jumlah dan harganya dulu, karena AI
            bisa keliru. Belum ada yang tersimpan sampai kamu klik{' '}
            <strong className="font-semibold">Simpan draft</strong>.
          </span>
        </p>
      ) : null}
      {draftId && !draft ? (
        <p
          role="status"
          className="mb-5 rounded-lg border border-warn/20 bg-warn-bg px-4 py-3 text-sm text-warn"
        >
          Draft dari Asisten tidak ditemukan lagi (draft disimpan sehari di browser ini). Isi form
          di bawah, atau buka lagi lewat tombol{' '}
          <strong className="font-semibold">Buka di form</strong> di chat Asisten.
        </p>
      ) : null}
      {sample ? (
        <p className="mb-5 rounded-lg border border-info/20 bg-info-bg px-4 py-3 text-sm text-info">
          Ini contoh isian dengan harga pasaran. Pilih pelanggan, sesuaikan uraian dan harga, lalu
          simpan. Setelah itu klik <strong className="font-semibold">Kirim ke pelanggan</strong>{' '}
          untuk membuat link yang bisa dikirim lewat WhatsApp.
        </p>
      ) : null}
      <QuoteEditor
        key={draftId ?? 'new'}
        newCustomerName={draft?.newCustomerName ?? undefined}
        defaultValues={
          draft
            ? {
                customerId: draft.customerId,
                attention: draft.attention,
                subject: draft.subject,
                issueDate: defaults.issueDate,
                validUntil: draft.validDays
                  ? addDays(defaults.issueDate, draft.validDays)
                  : defaults.validUntil,
                paymentTerms: draft.paymentTerms,
                terms: defaults.terms,
                notes: draft.notes,
                taxMode: draft.taxMode,
                items: draft.items,
              }
            : {
                customerId: lead?.customerId ?? '',
                attention: lead?.company ? lead.name : '',
                subject: sample?.subject ?? '',
                issueDate: defaults.issueDate,
                validUntil: defaults.validUntil,
                paymentTerms: sample?.paymentTerms ?? '',
                terms: defaults.terms,
                notes: '',
                taxMode: defaults.taxMode,
                items: sample
                  ? sample.items.map((item) => ({ ...emptyItem(), ...item }))
                  : lead?.jobType
                    ? [{ ...emptyItem(), description: lead.jobType, details: lead.quantity ?? '' }]
                    : [emptyItem()],
              }
        }
        taxRate={defaults.taxRate}
        submitLabel="Simpan draft"
        pending={create.isPending}
        error={create.error?.message}
        onSubmit={(data) => create.mutate(data)}
        cancel={
          <Link to="/penawaran" className={buttonVariants()}>
            Batal
          </Link>
        }
      />
    </>
  )
}
