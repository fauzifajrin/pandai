import { formatDecimalInput } from '@fabrikasi/core/money'
import type { ProjectData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { ProjectEditor } from '@/components/project-editor'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { requireCan } from '@/lib/me'
import { projectDefaultsQuery, projectQuery } from '@/lib/projects'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_app/proyek/baru')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'projects.edit'),
  validateSearch: (search: Record<string, unknown>): { quote?: string } =>
    typeof search.quote === 'string' && uuid.test(search.quote) ? { quote: search.quote } : {},
  loaderDeps: ({ search }) => ({ quote: search.quote }),
  loader: ({ context: { queryClient }, deps }) =>
    Promise.all([
      queryClient.ensureQueryData(projectDefaultsQuery(deps.quote)),
      queryClient.ensureQueryData(customersQuery),
    ]),
  component: NewProjectPage,
})

function NewProjectPage() {
  const { quote: quoteId } = Route.useSearch()
  const { data: defaults } = useSuspenseQuery(projectDefaultsQuery(quoteId))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const quote = defaults.quote

  const create = useMutation({
    mutationFn: async (json: ProjectData) => (await ok(client.api.projects.$post({ json }))).json(),
    onSuccess: async (project) => {
      queryClient.setQueryData(projectQuery(project.id).queryKey, project)
      // The quote's defaults would now answer "already a project"; drop them instead of refetching.
      queryClient.removeQueries({ queryKey: ['projects', 'defaults'] })
      await queryClient.invalidateQueries({ queryKey: ['projects', 'list'] })
      await queryClient.invalidateQueries({ queryKey: ['quotes'] })
      await navigate({ to: '/proyek/$id', params: { id: project.id } })
    },
  })

  return (
    <>
      <Breadcrumb items={[{ label: 'Proyek', to: '/proyek' }, { label: 'Baru' }]} />
      <PageHeader
        title="Proyek baru"
        description={
          quote
            ? `Dari penawaran ${quote.number}. Nomor proyek dibuat otomatis saat disimpan.`
            : 'Dari PO pelanggan. Nomor proyek dibuat otomatis saat disimpan.'
        }
      />
      <ProjectEditor
        defaultValues={{
          quoteId: quote?.id ?? null,
          name: quote?.subject ?? '',
          customerId: quote?.customerId ?? '',
          location: '',
          poNumber: '',
          poDate: '',
          startDate: defaults.startDate,
          targetDate: '',
          contractValue: quote ? formatDecimalInput(quote.subtotal) : '',
          taxMode: defaults.taxMode,
          terms: [],
          retentionPercent: '0',
          notes: '',
        }}
        taxRate={defaults.taxRate}
        source={
          quote
            ? {
                number: quote.number,
                customerName: quote.customerName,
                subtotal: quote.subtotal,
                paymentTerms: quote.paymentTerms,
              }
            : null
        }
        submitLabel="Simpan proyek"
        pending={create.isPending}
        error={create.error?.message}
        onSubmit={(data) => create.mutate(data)}
        cancel={
          quote ? (
            <Link to="/penawaran/$id" params={{ id: quote.id }} className={buttonVariants()}>
              Batal
            </Link>
          ) : (
            <Link to="/proyek" className={buttonVariants()}>
              Batal
            </Link>
          )
        }
      />
    </>
  )
}
