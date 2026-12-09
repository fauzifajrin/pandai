import type { PurchaseData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { PurchaseEditor } from '@/components/purchase-editor'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { requireCan } from '@/lib/me'
import { emptyPurchaseLine, purchaseDefaultsQuery, purchaseQuery } from '@/lib/purchases'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_app/pembelian/baru')({
  validateSearch: (search: Record<string, unknown>): { proyek?: string; vendor?: string } => ({
    proyek:
      typeof search.proyek === 'string' && uuid.test(search.proyek) ? search.proyek : undefined,
    vendor:
      typeof search.vendor === 'string' && uuid.test(search.vendor) ? search.vendor : undefined,
  }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'purchases.edit'),
  loader: ({ context }) => context.queryClient.ensureQueryData(purchaseDefaultsQuery),
  component: NewPurchasePage,
})

function NewPurchasePage() {
  const { proyek, vendor } = Route.useSearch()
  const { data: defaults } = useSuspenseQuery(purchaseDefaultsQuery)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const create = useMutation({
    mutationFn: async (json: PurchaseData) =>
      (await ok(client.api.purchases.$post({ json }))).json(),
    onSuccess: async (po) => {
      queryClient.setQueryData(purchaseQuery(po.id).queryKey, po)
      await queryClient.invalidateQueries({ queryKey: ['purchases', 'list'] })
      await navigate({ to: '/pembelian/$id', params: { id: po.id } })
    },
  })

  return (
    <>
      <Breadcrumb items={[{ label: 'Pembelian', to: '/pembelian' }, { label: 'PO baru' }]} />
      <PageHeader
        title="PO baru"
        description="Disimpan sebagai draft. Setelah dicek, tandai dipesan dan kirim PDF-nya ke vendor."
      />
      <PurchaseEditor
        defaultValues={{
          vendorId: vendor ?? '',
          projectId: proyek ?? null,
          issueDate: defaults.issueDate,
          expectedDate: defaults.expectedDate,
          taxRate: '0',
          terms: defaults.terms,
          notes: '',
          items: [emptyPurchaseLine()],
        }}
        submitLabel="Simpan draft"
        pending={create.isPending}
        error={create.error?.message}
        onSubmit={(data) => create.mutate(data)}
        cancel={
          <Link to="/pembelian" className={buttonVariants({ variant: 'ghost' })}>
            Batal
          </Link>
        }
      />
    </>
  )
}
