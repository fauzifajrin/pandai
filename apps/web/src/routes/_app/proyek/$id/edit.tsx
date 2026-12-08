import { formatDecimalInput } from '@fabrikasi/core/money'
import type { ProjectData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { ProjectEditor } from '@/components/project-editor'
import { buttonVariants } from '@/components/ui/button'
import { ApiError, client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { requireCan } from '@/lib/me'
import { projectQuery } from '@/lib/projects'

export const Route = createFileRoute('/_app/proyek/$id/edit')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'projects.edit'),
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([
      queryClient.ensureQueryData(projectQuery(params.id)),
      queryClient.ensureQueryData(customersQuery),
    ]),
  component: EditProjectPage,
})

function EditProjectPage() {
  const { id } = Route.useParams()
  const { data: project } = useSuspenseQuery(projectQuery(id))
  // Only roles that may edit see the contract value; the route error explains the rest.
  if (project.valueHidden) throw new ApiError(403, 'Peranmu tidak punya akses untuk ini')
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: async (json: ProjectData) =>
      (await ok(client.api.projects[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(projectQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['projects', 'list'] })
      await navigate({ to: '/proyek/$id', params: { id } })
    },
  })

  return (
    <>
      <Breadcrumb
        items={[{ label: 'Proyek', to: '/proyek' }, { label: project.number }, { label: 'Ubah' }]}
      />
      <PageHeader title={`Ubah ${project.number}`} description={project.name} />
      <ProjectEditor
        defaultValues={{
          name: project.name,
          customerId: project.customerId,
          location: project.location ?? '',
          poNumber: project.poNumber ?? '',
          poDate: project.poDate ?? '',
          poFileId: project.poFileId,
          startDate: project.startDate ?? '',
          targetDate: project.targetDate ?? '',
          contractValue: formatDecimalInput(project.contractValue),
          taxMode: project.taxMode,
          retentionPercent: formatDecimalInput(project.retentionPercent),
          terms: project.terms.map((t) => ({
            id: t.id,
            label: t.label,
            percent: formatDecimalInput(t.percent),
            note: t.note ?? '',
            requiresBast: t.requiresBast,
          })),
          notes: project.notes ?? '',
        }}
        taxRate={project.taxRate}
        poFile={project.poFile}
        source={
          project.quote
            ? {
                number: project.quote.number,
                customerName: project.customer.name,
                subtotal: project.quote.subtotal,
              }
            : null
        }
        submitLabel="Simpan perubahan"
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={(data) => save.mutate(data)}
        cancel={
          <Link to="/proyek/$id" params={{ id }} className={buttonVariants()}>
            Batal
          </Link>
        }
      />
    </>
  )
}
