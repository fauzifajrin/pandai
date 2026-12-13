import { formatDecimalInput } from '@fabrikasi/core/money'
import type { QuoteData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { QuoteEditor } from '@/components/quote-editor'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { requireCan } from '@/lib/me'
import { quoteQuery } from '@/lib/quotes'

export const Route = createFileRoute('/_app/penawaran/$id/edit')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'quotes.edit'),
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([
      queryClient.ensureQueryData(quoteQuery(params.id)),
      queryClient.ensureQueryData(customersQuery),
    ]),
  component: EditQuotePage,
})

function EditQuotePage() {
  const { id } = Route.useParams()
  const { data: quote } = useSuspenseQuery(quoteQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: async (json: QuoteData) =>
      (await ok(client.api.quotes[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(quoteQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['quotes', 'list'] })
      await navigate({ to: '/penawaran/$id', params: { id } })
    },
  })

  const crumbs = [
    { label: 'Penawaran', to: '/penawaran' as const },
    { label: quote.number },
    { label: 'Ubah' },
  ]

  if (quote.status !== 'draft') {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title={`Ubah ${quote.number}`} />
        <Card className="p-6 text-muted-foreground">
          Penawaran ini sudah tidak berstatus draft, jadi tidak bisa diubah langsung.{' '}
          <Link
            to="/penawaran/$id"
            params={{ id }}
            className="font-medium text-accent-foreground hover:underline"
          >
            Kembali ke penawaran
          </Link>{' '}
          lalu pilih Buat revisi.
        </Card>
      </>
    )
  }

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader title={`Ubah ${quote.number}`} description={quote.subject} />
      <QuoteEditor
        defaultValues={{
          customerId: quote.customerId,
          attention: quote.attention ?? '',
          subject: quote.subject,
          issueDate: quote.issueDate,
          validUntil: quote.validUntil,
          paymentTerms: quote.paymentTerms ?? '',
          terms: quote.terms ?? '',
          notes: quote.notes ?? '',
          taxMode: quote.taxMode,
          items: quote.items.map((item) => ({
            description: item.description,
            details: item.details ?? '',
            qty: formatDecimalInput(item.qty),
            unit: item.unit,
            unitPrice: formatDecimalInput(item.unitPrice),
            discount: Number(item.discount) ? formatDecimalInput(item.discount) : '',
          })),
        }}
        lockedCustomerName={quote.revision > 0 ? quote.customerSnapshot.name : undefined}
        taxRate={quote.taxRate}
        submitLabel="Simpan perubahan"
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={(data) => save.mutate(data)}
        cancel={
          <Link to="/penawaran/$id" params={{ id }} className={buttonVariants()}>
            Batal
          </Link>
        }
      />
    </>
  )
}
