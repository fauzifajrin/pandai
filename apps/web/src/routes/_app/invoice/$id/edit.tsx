import type { InvoiceData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { InvoiceEditor } from '@/components/invoice-editor'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { invoiceQuery, invoiceToInput } from '@/lib/invoices'
import { requireCan } from '@/lib/me'

export const Route = createFileRoute('/_app/invoice/$id/edit')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'invoices.edit'),
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([
      queryClient.ensureQueryData(invoiceQuery(params.id)),
      queryClient.ensureQueryData(customersQuery),
    ]),
  component: EditInvoicePage,
})

function EditInvoicePage() {
  const { id } = Route.useParams()
  const { data: invoice } = useSuspenseQuery(invoiceQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: async (json: InvoiceData) =>
      (await ok(client.api.invoices[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(invoiceQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['invoices'] })
      await navigate({ to: '/invoice/$id', params: { id } })
    },
  })

  const crumbs = [
    { label: 'Invoice', to: '/invoice' as const },
    { label: invoice.number, to: '/invoice/$id' as const, params: { id } },
    { label: 'Ubah' },
  ]
  const back = (
    <Link to="/invoice/$id" params={{ id }} className={buttonVariants()}>
      Batal
    </Link>
  )

  if (invoice.status === 'cancelled' || Number(invoice.paidAmount) > 0) {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title={`Ubah ${invoice.number}`} />
        <Card className="p-6 text-muted-foreground">
          {invoice.status === 'cancelled'
            ? 'Invoice yang dibatalkan tidak bisa diubah.'
            : 'Invoice ini sudah dibayar. Hapus pembayarannya dulu kalau perlu mengubah.'}{' '}
          <Link
            to="/invoice/$id"
            params={{ id }}
            className="font-medium text-accent-foreground hover:underline"
          >
            Kembali ke invoice
          </Link>
        </Card>
      </>
    )
  }

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader title={`Ubah ${invoice.number}`} />
      <InvoiceEditor
        defaultValues={invoiceToInput(invoice)}
        context={{
          project: invoice.project,
          term: invoice.term,
          quote: invoice.quote,
          retention: null,
        }}
        ppnRate={invoice.taxRate}
        submitLabel="Simpan perubahan"
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={(data) => save.mutate(data)}
        cancel={back}
      />
    </>
  )
}
