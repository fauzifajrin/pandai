import type { QuoteData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { emptyItem, QuoteEditor } from '@/components/quote-editor'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { requireCan } from '@/lib/me'
import { quoteDefaultsQuery, quoteQuery } from '@/lib/quotes'

export const Route = createFileRoute('/_app/penawaran/baru')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'quotes.edit'),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(quoteDefaultsQuery),
      queryClient.ensureQueryData(customersQuery),
    ]),
  component: NewQuotePage,
})

function NewQuotePage() {
  const { data: defaults } = useSuspenseQuery(quoteDefaultsQuery)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const create = useMutation({
    mutationFn: async (json: QuoteData) => (await ok(client.api.quotes.$post({ json }))).json(),
    onSuccess: async (quote) => {
      queryClient.setQueryData(quoteQuery(quote.id).queryKey, quote)
      await queryClient.invalidateQueries({ queryKey: ['quotes', 'list'] })
      await navigate({ to: '/penawaran/$id', params: { id: quote.id } })
    },
  })

  return (
    <>
      <Breadcrumb items={[{ label: 'Penawaran', to: '/penawaran' }, { label: 'Baru' }]} />
      <PageHeader title="Penawaran baru" description="Nomor dibuat otomatis saat disimpan." />
      <QuoteEditor
        defaultValues={{
          customerId: '',
          attention: '',
          subject: '',
          issueDate: defaults.issueDate,
          validUntil: defaults.validUntil,
          paymentTerms: '',
          terms: defaults.terms,
          notes: '',
          taxMode: defaults.taxMode,
          items: [emptyItem()],
        }}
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
