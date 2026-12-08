import type { DeliveryOrderData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { DeliveryEditor } from '@/components/delivery-editor'
import { PageHeader } from '@/components/page-header'
import { ProjectPicker } from '@/components/project-picker'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { deliveryDefaultsQuery, deliveryQuery } from '@/lib/handovers'
import { requireCan } from '@/lib/me'
import { projectsQuery } from '@/lib/projects'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_app/surat-jalan/baru')({
  validateSearch: (search: Record<string, unknown>): { proyek?: string } =>
    typeof search.proyek === 'string' && uuid.test(search.proyek) ? { proyek: search.proyek } : {},
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'documents.edit'),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    deps.proyek
      ? queryClient.ensureQueryData(deliveryDefaultsQuery(deps.proyek))
      : queryClient.ensureQueryData(projectsQuery('active')),
  component: NewDeliveryPage,
})

const crumbs = [{ label: 'Surat jalan', to: '/surat-jalan' as const }, { label: 'Baru' }]

function NewDeliveryPage() {
  const { proyek } = Route.useSearch()
  const navigate = useNavigate()
  if (!proyek) {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title="Surat jalan baru" />
        <ProjectPicker
          hint="Barang dari penawaran proyek ini langsung terisi, lengkap dengan sisa yang belum dikirim."
          onPick={(id) => void navigate({ to: '/surat-jalan/baru', search: { proyek: id } })}
        />
      </>
    )
  }
  return <NewDeliveryForm projectId={proyek} />
}

function NewDeliveryForm({ projectId }: { projectId: string }) {
  const { data: defaults } = useSuspenseQuery(deliveryDefaultsQuery(projectId))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const create = useMutation({
    mutationFn: async (json: DeliveryOrderData) =>
      (await ok(client.api.deliveries.$post({ json }))).json(),
    onSuccess: async (order) => {
      queryClient.setQueryData(deliveryQuery(order.id).queryKey, order)
      await queryClient.invalidateQueries({ queryKey: ['handovers'] })
      await navigate({ to: '/surat-jalan/$id', params: { id: order.id } })
    },
  })

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader title="Surat jalan baru" />
      <DeliveryEditor
        defaultValues={defaults.values}
        context={defaults.context}
        available={defaults.context.progress}
        submitLabel="Simpan surat jalan"
        pending={create.isPending}
        error={create.error?.message}
        onSubmit={(data) => create.mutate(data)}
        cancel={
          <Link
            to="/proyek/$id"
            params={{ id: projectId }}
            className={buttonVariants({ variant: 'ghost' })}
          >
            Batal
          </Link>
        }
      />
    </>
  )
}
