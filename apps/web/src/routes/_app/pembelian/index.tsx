import { formatQty, formatRupiah } from '@fabrikasi/core/money'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { requireCan, useCan } from '@/lib/me'
import {
  type PurchaseRow,
  type PurchaseView,
  purchaseStatusMeta,
  purchasesQuery,
} from '@/lib/purchases'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const views: { value: PurchaseView; label: string }[] = [
  { value: 'open', label: 'Berjalan' },
  { value: 'payable', label: 'Belum lunas' },
  { value: 'all', label: 'Semua' },
]

export const Route = createFileRoute('/_app/pembelian/')({
  validateSearch: (search: Record<string, unknown>): { view?: PurchaseView } => ({
    view: views.some((v) => v.value === search.view) ? (search.view as PurchaseView) : undefined,
  }),
  loaderDeps: ({ search }) => ({ view: search.view ?? 'open' }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'purchases.view'),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(purchasesQuery(deps.view)),
  component: PurchasesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function PurchasesPage() {
  const { view = 'open' } = Route.useSearch()
  const { data } = useSuspenseQuery(purchasesQuery(view))
  const can = useCan()
  const [q, setQ] = useState('')

  const needle = q.trim().toLowerCase()
  const rows = data.rows.filter(
    (r) =>
      !needle ||
      [r.number, r.vendorName, r.project?.number, r.project?.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle),
  )

  return (
    <>
      <PageHeader
        title="Pembelian"
        description="PO ke vendor material: harga per batang atau per kg, catat barang datang, lalu bayar dari kas."
        actions={
          can('purchases.edit') ? (
            <Link to="/pembelian/baru" className={buttonVariants({ variant: 'primary' })}>
              <Plus aria-hidden="true" />
              Buat PO
            </Link>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari PO"
            placeholder="Cari nomor, vendor, proyek"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <nav className="flex rounded-lg border border-input bg-card p-0.5" aria-label="Tampilan">
          {views.map((v) => (
            <Link
              key={v.value}
              to="/pembelian"
              search={{ view: v.value === 'open' ? undefined : v.value }}
              aria-pressed={view === v.value}
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium text-muted-foreground no-underline hover:text-foreground',
                view === v.value && 'bg-accent text-accent-foreground',
              )}
            >
              {v.label}
            </Link>
          ))}
        </nav>
        <p className="text-sm text-muted-foreground sm:ml-auto">
          Hutang ke vendor{' '}
          <strong className="font-semibold text-foreground tabular-nums">
            {formatRupiah(data.payable)}
          </strong>
        </p>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead className="hidden sm:table-header-group">
              <tr>
                <th scope="col" className={th}>
                  PO
                </th>
                <th scope="col" className={th}>
                  Vendor
                </th>
                <th scope="col" className={th}>
                  Status
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Total
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Sisa bayar
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-muted-foreground">
                    {data.rows.length === 0
                      ? view === 'payable'
                        ? 'Tidak ada PO yang belum lunas.'
                        : 'Belum ada PO. Buat PO waktu pesan material ke vendor, supaya barang datang dan hutangnya tercatat.'
                      : 'Tidak ada PO yang cocok.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => <PurchaseTableRow key={row.id} row={row} />)
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function PurchaseTableRow({ row }: { row: PurchaseRow }) {
  const meta = purchaseStatusMeta[row.status]
  const owing = row.status !== 'draft' && row.status !== 'cancelled'
  const left = owing ? Math.max(Number(row.total) - Number(row.paid), 0) : 0
  const partly = row.status === 'partial' || row.status === 'ordered'
  return (
    <tr className="relative hover:bg-subtle max-sm:grid max-sm:gap-1 max-sm:border-b max-sm:border-divider max-sm:px-5 max-sm:py-3 max-sm:[&>td]:border-0 max-sm:[&>td]:p-0">
      <td className={td}>
        <Link
          to="/pembelian/$id"
          params={{ id: row.id }}
          className="font-medium text-foreground tabular-nums no-underline after:absolute after:inset-0 hover:underline"
        >
          {row.number}
        </Link>
        <div className="text-[13px] text-faint">
          {formatDate(row.issueDate)}
          {row.expectedDate && partly ? ` · kirim ${formatDate(row.expectedDate)}` : ''}
        </div>
      </td>
      <td className={cn(td, 'max-w-72')}>
        <div className="truncate">{row.vendorName}</div>
        {row.project ? (
          <div className="truncate text-[13px] text-faint">
            {row.project.number} · {row.project.name}
          </div>
        ) : null}
      </td>
      <td className={td}>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {row.status === 'partial' ? (
          <div className="mt-1 text-[13px] text-faint tabular-nums">
            {formatQty(row.receivedQty)} dari {formatQty(row.orderedQty)} datang
          </div>
        ) : null}
      </td>
      <td className={cn(td, 'text-right tabular-nums whitespace-nowrap max-sm:text-left')}>
        {formatRupiah(row.total)}
      </td>
      <td className={cn(td, 'text-right tabular-nums whitespace-nowrap max-sm:text-left')}>
        {!owing ? (
          <span className="text-faint">—</span>
        ) : left > 0 ? (
          <span className="font-medium">{formatRupiah(String(left))}</span>
        ) : (
          <Badge tone="ok">Lunas</Badge>
        )}
      </td>
    </tr>
  )
}
