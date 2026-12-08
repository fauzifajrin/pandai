import type { DeliveryOrderData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { DeliveryEditor } from '@/components/delivery-editor'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { deliveryQuery, deliveryToInput } from '@/lib/handovers'
import { requireCan } from '@/lib/me'

export const Route = createFileRoute('/_app/surat-jalan/$id/edit')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'documents.edit'),
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(deliveryQuery(params.id)),
  component: EditDeliveryPage,
})

function EditDeliveryPage() {
  const { id } = Route.useParams()
  const { data: order } = useSuspenseQuery(deliveryQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: async (json: DeliveryOrderData) =>
      (await ok(client.api.deliveries[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(deliveryQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['handovers'] })
      await navigate({ to: '/surat-jalan/$id', params: { id } })
    },
  })

  const crumbs = [
    { label: 'Surat jalan', to: '/surat-jalan' as const },
    { label: order.number, to: '/surat-jalan/$id' as const, params: { id } },
    { label: 'Ubah' },
  ]
  const back = (
    <Link to="/surat-jalan/$id" params={{ id }} className={buttonVariants({ variant: 'ghost' })}>
      Batal
    </Link>
  )

  if (order.status === 'delivered' || order.status === 'cancelled') {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title={`Ubah ${order.number}`} />
        <Card className="p-6 text-muted-foreground">
          {order.status === 'delivered'
            ? 'Surat jalan yang sudah diterima tidak bisa diubah.'
            : 'Surat jalan yang dibatalkan tidak bisa diubah.'}{' '}
          <Link
            to="/surat-jalan/$id"
            params={{ id }}
            className="font-medium text-accent-foreground hover:underline"
          >
            Kembali ke surat jalan
          </Link>
        </Card>
      </>
    )
  }

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader title={`Ubah ${order.number}`} />
      <DeliveryEditor
        defaultValues={deliveryToInput(order)}
        context={{ project: order.project, customer: order.customer }}
        available={order.available}
        submitLabel="Simpan perubahan"
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={(data) => save.mutate(data)}
        cancel={back}
      />
    </>
  )
}
