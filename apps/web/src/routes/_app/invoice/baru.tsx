import type { InvoiceData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { InvoiceEditor } from '@/components/invoice-editor'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { invoiceDefaultsQuery, invoiceQuery } from '@/lib/invoices'
import { requireCan } from '@/lib/me'

type Search = { termin?: string; penawaran?: string; retensi?: string }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = (value: unknown) => (typeof value === 'string' && uuid.test(value) ? value : undefined)

const defaultsFor = (s: Search) => ({ term: s.termin, quote: s.penawaran, retention: s.retensi })

export const Route = createFileRoute('/_app/invoice/baru')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    termin: id(search.termin),
    penawaran: id(search.penawaran),
    retensi: id(search.retensi),
  }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'invoices.edit'),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    Promise.all([
      queryClient.ensureQueryData(invoiceDefaultsQuery(defaultsFor(deps))),
      queryClient.ensureQueryData(customersQuery),
    ]),
  component: NewInvoicePage,
})

function NewInvoicePage() {
  const search = Route.useSearch()
  const { data: defaults } = useSuspenseQuery(invoiceDefaultsQuery(defaultsFor(search)))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const create = useMutation({
    mutationFn: async (json: InvoiceData) => (await ok(client.api.invoices.$post({ json }))).json(),
    onSuccess: async (invoice) => {
      queryClient.setQueryData(invoiceQuery(invoice.id).queryKey, invoice)
      await queryClient.invalidateQueries({ queryKey: ['invoices'] })
      // The quote's page now links to this invoice instead of offering a new one.
      if (invoice.quote) {
        await queryClient.invalidateQueries({ queryKey: ['quotes', 'detail', invoice.quote.id] })
      }
      await navigate({ to: '/invoice/$id', params: { id: invoice.id } })
    },
  })

  const project = defaults.context.project
  const title =
    defaults.values.kind === 'retention'
      ? 'Invoice retensi'
      : defaults.values.kind === 'term'
        ? 'Invoice termin'
        : 'Invoice baru'

  return (
    <>
      <Breadcrumb
        items={[
          project
            ? { label: project.number, to: '/proyek/$id', params: { id: project.id } }
            : { label: 'Invoice', to: '/invoice' },
          { label: 'Baru' },
        ]}
      />
      <PageHeader title={title} description="Nomor dibuat otomatis saat disimpan." />
      <InvoiceEditor
        defaultValues={defaults.values}
        context={defaults.context}
        ppnRate={defaults.ppnRate}
        submitLabel="Simpan draft"
        pending={create.isPending}
        error={create.error?.message}
        onSubmit={(data) => create.mutate(data)}
        cancel={
          project ? (
            <Link to="/proyek/$id" params={{ id: project.id }} className={buttonVariants()}>
              Batal
            </Link>
          ) : (
            <Link to="/invoice" className={buttonVariants()}>
              Batal
            </Link>
          )
        }
      />
    </>
  )
}
