import { todayIn } from '@fabrikasi/core/numbering'
import type { CashTransactionData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Breadcrumb } from '@/components/breadcrumb'
import { CashTransactionForm } from '@/components/cash-transaction-form'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { cashAccountsQuery, cashCategoriesQuery, cashProjectsQuery } from '@/lib/cash'
import { requireCan, useCan } from '@/lib/me'
import { vendorOptionsQuery } from '@/lib/vendors'

type Search = { akun?: string; proyek?: string; vendor?: string; arah?: 'masuk' }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = (value: unknown) => (typeof value === 'string' && uuid.test(value) ? value : undefined)

export const Route = createFileRoute('/_app/kas/baru')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'cash.edit', 'cash.record'),
  validateSearch: (search: Record<string, unknown>): Search => ({
    akun: id(search.akun),
    proyek: id(search.proyek),
    vendor: id(search.vendor),
    arah: search.arah === 'masuk' ? 'masuk' : undefined,
  }),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(cashAccountsQuery),
      queryClient.ensureQueryData(cashCategoriesQuery),
      queryClient.ensureQueryData(cashProjectsQuery),
      queryClient.ensureQueryData(vendorOptionsQuery),
    ]),
  component: NewTransactionPage,
})

function NewTransactionPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const can = useCan()
  const projectCostOnly = !can('cash.edit')
  const { data: accounts } = useSuspenseQuery(cashAccountsQuery)
  const firstAccount = accounts.find((a) => !a.archived)?.id ?? ''

  const create = useMutation({
    mutationFn: async (json: CashTransactionData) =>
      (await ok(client.api.cash.transactions.$post({ json }))).json(),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['cash'] })
      if (search.proyek) {
        await navigate({ to: '/proyek/$id', params: { id: search.proyek } })
      } else {
        await navigate({
          to: '/kas',
          search: projectCostOnly
            ? { periode: created.date.slice(0, 7) }
            : { akun: search.akun, periode: created.date.slice(0, 7) },
        })
      }
    },
  })

  const back = search.proyek ? (
    <Link to="/proyek/$id" params={{ id: search.proyek }} className={buttonVariants()}>
      Batal
    </Link>
  ) : (
    <Link to="/kas" search={{ akun: search.akun }} className={buttonVariants()}>
      Batal
    </Link>
  )

  const title = projectCostOnly ? 'Catat biaya proyek' : 'Catat transaksi'
  return (
    <>
      <Breadcrumb
        items={[{ label: projectCostOnly ? 'Biaya proyek' : 'Kas', to: '/kas' }, { label: title }]}
      />
      <PageHeader title={title} />
      <div className="max-w-[760px]">
        <CashTransactionForm
          defaultValues={{
            direction: search.arah === 'masuk' && !projectCostOnly ? 'in' : 'out',
            accountId: search.akun ?? firstAccount,
            date: todayIn(),
            amount: '',
            description: '',
            categoryId: '',
            projectId: search.proyek ?? '',
            costType: null,
            receiptFileId: null,
            vendorId: search.vendor ?? '',
          }}
          projectCostOnly={projectCostOnly}
          submitLabel="Simpan"
          pending={create.isPending}
          error={create.error?.message}
          onSubmit={(data) => create.mutate(data)}
          actions={back}
        />
      </div>
    </>
  )
}
