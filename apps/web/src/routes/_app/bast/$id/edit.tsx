import type { BastData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { BastEditor } from '@/components/bast-editor'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { bastQuery, bastToInput } from '@/lib/handovers'
import { requireCan } from '@/lib/me'

export const Route = createFileRoute('/_app/bast/$id/edit')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'documents.edit'),
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(bastQuery(params.id)),
  component: EditBastPage,
})

function EditBastPage() {
  const { id } = Route.useParams()
  const { data: bast } = useSuspenseQuery(bastQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: async (json: BastData) =>
      (await ok(client.api.basts[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(bastQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['handovers'] })
      await navigate({ to: '/bast/$id', params: { id } })
    },
  })

  const crumbs = [
    { label: 'BAST', to: '/bast' as const },
    { label: bast.number, to: '/bast/$id' as const, params: { id } },
    { label: 'Ubah' },
  ]

  if (bast.status !== 'draft') {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title={`Ubah ${bast.number}`} />
        <Card className="p-6 text-muted-foreground">
          {bast.status === 'signed'
            ? 'BAST yang sudah ditandatangani tidak bisa diubah. Batalkan lalu buat yang baru.'
            : 'BAST yang dibatalkan tidak bisa diubah.'}{' '}
          <Link
            to="/bast/$id"
            params={{ id }}
            className="font-medium text-accent-foreground hover:underline"
          >
            Kembali ke BAST
          </Link>
        </Card>
      </>
    )
  }

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader title={`Ubah ${bast.number}`} />
      <BastEditor
        defaultValues={bastToInput(bast)}
        context={{ project: bast.project }}
        submitLabel="Simpan perubahan"
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={(data) => save.mutate(data)}
        cancel={
          <Link to="/bast/$id" params={{ id }} className={buttonVariants({ variant: 'ghost' })}>
            Batal
          </Link>
        }
      />
    </>
  )
}
