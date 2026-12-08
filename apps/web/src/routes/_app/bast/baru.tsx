import type { BastData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { BastEditor } from '@/components/bast-editor'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { ProjectPicker } from '@/components/project-picker'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { bastDefaultsQuery, bastQuery } from '@/lib/handovers'
import { requireCan } from '@/lib/me'
import { projectsQuery } from '@/lib/projects'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_app/bast/baru')({
  validateSearch: (search: Record<string, unknown>): { proyek?: string } =>
    typeof search.proyek === 'string' && uuid.test(search.proyek) ? { proyek: search.proyek } : {},
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'documents.edit'),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    deps.proyek
      ? queryClient.ensureQueryData(bastDefaultsQuery(deps.proyek))
      : queryClient.ensureQueryData(projectsQuery('active')),
  component: NewBastPage,
})

const crumbs = [{ label: 'BAST', to: '/bast' as const }, { label: 'Baru' }]

function NewBastPage() {
  const { proyek } = Route.useSearch()
  const navigate = useNavigate()
  if (!proyek) {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title="BAST baru" />
        <ProjectPicker
          hint="Data pihak pertama dan kedua diambil dari customer proyek dan profil perusahaan."
          onPick={(id) => void navigate({ to: '/bast/baru', search: { proyek: id } })}
        />
      </>
    )
  }
  return <NewBastForm projectId={proyek} />
}

function NewBastForm({ projectId }: { projectId: string }) {
  const { data: defaults } = useSuspenseQuery(bastDefaultsQuery(projectId))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const create = useMutation({
    mutationFn: async (json: BastData) => (await ok(client.api.basts.$post({ json }))).json(),
    onSuccess: async (bast) => {
      queryClient.setQueryData(bastQuery(bast.id).queryKey, bast)
      await queryClient.invalidateQueries({ queryKey: ['handovers'] })
      await navigate({ to: '/bast/$id', params: { id: bast.id } })
    },
  })

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader title="BAST baru" />
      <BastEditor
        defaultValues={defaults.values}
        context={defaults.context}
        submitLabel="Simpan BAST"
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
