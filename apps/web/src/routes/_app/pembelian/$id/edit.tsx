import type { PurchaseData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { PurchaseEditor } from '@/components/purchase-editor'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { requireCan } from '@/lib/me'
import { purchaseFormValues, purchaseQuery } from '@/lib/purchases'

export const Route = createFileRoute('/_app/pembelian/$id/edit')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'purchases.edit'),
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(purchaseQuery(params.id)),
  component: EditPurchasePage,
})

function EditPurchasePage() {
  const { id } = Route.useParams()
  const { data: po } = useSuspenseQuery(purchaseQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: async (json: PurchaseData) =>
      (await ok(client.api.purchases[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(purchaseQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['purchases', 'list'] })
      await navigate({ to: '/pembelian/$id', params: { id } })
    },
  })

  const crumbs = [
    { label: 'Pembelian', to: '/pembelian' as const },
    { label: po.number, to: '/pembelian/$id' as const, params: { id } },
    { label: 'Ubah' },
  ]
  const back = (
    <Link to="/pembelian/$id" params={{ id }} className={buttonVariants({ variant: 'ghost' })}>
      Batal
    </Link>
  )

  if (po.status !== 'draft') {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader title={`Ubah ${po.number}`} />
        <Card className="p-6 text-muted-foreground">
          PO yang sudah dipesan tidak bisa diubah. Kalau pesanan berubah, batalkan PO ini lalu buat
          yang baru.{' '}
          <Link
            to="/pembelian/$id"
            params={{ id }}
            className="font-medium text-accent-foreground hover:underline"
          >
            Kembali ke PO
          </Link>
        </Card>
      </>
    )
  }

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader title={`Ubah ${po.number}`} />
      <PurchaseEditor
        defaultValues={purchaseFormValues(po)}
        currentVendor={po.vendor}
        submitLabel="Simpan perubahan"
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={(data) => save.mutate(data)}
        cancel={back}
      />
    </>
  )
}
