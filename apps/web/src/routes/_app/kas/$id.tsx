import { projectCostTypeLabel } from '@fabrikasi/core/cashbook'
import { formatDecimalInput, formatRupiah } from '@fabrikasi/core/money'
import type { CashTransactionData } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { CashTransactionForm } from '@/components/cash-transaction-form'
import { fileUrl } from '@/components/file-upload'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import {
  cashAccountsQuery,
  cashCategoriesQuery,
  cashProjectsQuery,
  cashTransactionQuery,
} from '@/lib/cash'
import { requireCan, useCan } from '@/lib/me'
import { formatDate, formatTimestamp } from '@/lib/quotes'
import { vendorOptionsQuery } from '@/lib/vendors'

export const Route = createFileRoute('/_app/kas/$id')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'cash.edit', 'cash.record'),
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([
      queryClient.ensureQueryData(cashTransactionQuery(params.id)),
      queryClient.ensureQueryData(cashAccountsQuery),
      queryClient.ensureQueryData(cashCategoriesQuery),
      queryClient.ensureQueryData(cashProjectsQuery),
      queryClient.ensureQueryData(vendorOptionsQuery),
    ]),
  component: TransactionPage,
})

function TransactionPage() {
  const { id } = Route.useParams()
  const { data: t } = useSuspenseQuery(cashTransactionQuery(id))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const can = useCan()
  const projectCostOnly = !can('cash.edit')
  /** Back to the book's month of `date`: the saved date, which an edit may have moved. */
  const backToBook = (date: string) =>
    navigate({ to: '/kas', search: { periode: date.slice(0, 7) } })

  const save = useMutation({
    mutationFn: async (json: CashTransactionData) =>
      (await ok(client.api.cash.transactions[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ['cash'] })
      await backToBook(saved.date)
    },
  })
  const remove = useMutation({
    mutationFn: async () =>
      (await ok(client.api.cash.transactions[':id'].$delete({ param: { id } }))).json(),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: cashTransactionQuery(id).queryKey })
      await queryClient.invalidateQueries({ queryKey: ['cash'] })
      await backToBook(t.date)
    },
  })
  const confirmRemove = (message: string) => {
    if (window.confirm(message)) remove.mutate()
  }

  const crumbs = [
    { label: projectCostOnly ? 'Biaya proyek' : 'Kas', to: '/kas' as const },
    { label: t.description },
  ]

  // Transfers and invoice payments are changed elsewhere; show them as they are.
  if (t.transferId || t.source === 'invoice_payment') {
    return (
      <>
        <Breadcrumb items={crumbs} />
        <PageHeader
          title={t.transferId ? 'Transfer antar akun' : 'Pembayaran invoice'}
          description={t.description}
          actions={
            t.transferId && can('cash.edit') ? (
              <Button
                variant="ghost"
                disabled={remove.isPending}
                onClick={() =>
                  confirmRemove('Hapus transfer ini? Kedua sisi transfer ikut terhapus.')
                }
              >
                <Trash2 aria-hidden="true" />
                Hapus transfer
              </Button>
            ) : null
          }
        />
        {remove.error ? (
          <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
            {remove.error.message}
          </p>
        ) : null}
        <Card className="max-w-[560px]">
          <dl className="grid gap-3 px-5 py-4 text-sm">
            <Row label="Tanggal">{formatDate(t.date)}</Row>
            <Row label="Jumlah">
              <span className="font-semibold tabular-nums">{formatRupiah(t.amount)}</span>
            </Row>
            {t.transferId ? (
              <Row label={t.direction === 'out' ? 'Dari → ke' : 'Ke ← dari'}>
                {t.account.name} {t.direction === 'out' ? '→' : '←'} {t.transferAccountName}
              </Row>
            ) : (
              <Row label="Akun">{t.account.name}</Row>
            )}
            <Row label="Dicatat">
              {t.createdByName ?? '—'} · {formatTimestamp(t.createdAt)}
            </Row>
          </dl>
          {t.transferId ? (
            <p className="border-t border-divider px-5 py-3 text-[13px] text-faint">
              Transfer tidak bisa diubah. Hapus lalu catat ulang kalau ada yang salah.
            </p>
          ) : t.invoice ? (
            <p className="border-t border-divider px-5 py-3 text-[13px] text-faint">
              Diubah atau dihapus lewat invoice{' '}
              <Link
                to="/invoice/$id"
                params={{ id: t.invoice.id }}
                className="font-medium text-accent-foreground hover:underline"
              >
                {t.invoice.number}
              </Link>
              .
            </p>
          ) : null}
        </Card>
      </>
    )
  }

  return (
    <>
      <Breadcrumb items={crumbs} />
      <PageHeader
        title={projectCostOnly ? 'Ubah biaya proyek' : 'Ubah transaksi'}
        description={
          <>
            Dicatat {t.createdByName ?? '—'} · {formatTimestamp(t.createdAt)}
            {t.source === 'import' ? ' · dari impor Excel' : ''}
            {t.project && t.costType
              ? ` · ${t.project.number} ${projectCostTypeLabel[t.costType]}`
              : ''}
          </>
        }
      />
      {t.receiptFile?.contentType.startsWith('image/') ? (
        <a
          href={fileUrl(t.receiptFile.id)}
          target="_blank"
          rel="noreferrer"
          className="mb-5 block w-fit overflow-hidden rounded-lg border border-chrome"
        >
          <img
            src={fileUrl(t.receiptFile.id)}
            alt="Foto nota"
            className="max-h-48 max-w-full object-contain"
          />
        </a>
      ) : null}
      <div className="max-w-[760px]">
        <CashTransactionForm
          defaultValues={{
            direction: t.direction,
            accountId: t.account.id,
            date: t.date,
            amount: formatDecimalInput(t.amount),
            description: t.description,
            categoryId: t.category?.id ?? '',
            projectId: t.project?.id ?? '',
            costType: t.costType,
            receiptFileId: t.receiptFileId,
            vendorId: t.vendor?.id ?? '',
          }}
          receiptFile={t.receiptFile}
          projectCostOnly={projectCostOnly}
          submitLabel="Simpan perubahan"
          pending={save.isPending || remove.isPending}
          error={save.error?.message ?? remove.error?.message}
          onSubmit={(data) => save.mutate(data)}
          actions={
            <>
              <Button
                variant="ghost"
                className="mr-auto text-err hover:text-err"
                disabled={remove.isPending}
                onClick={() => confirmRemove(`Hapus "${t.description}"?`)}
              >
                <Trash2 aria-hidden="true" />
                Hapus
              </Button>
              <Link to="/kas" search={{ periode: t.date.slice(0, 7) }} className={buttonVariants()}>
                Batal
              </Link>
            </>
          }
        />
      </div>
    </>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
