import { formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { type QuoteStatus, quoteStatuses } from '@fabrikasi/core/schemas'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatDate, quoteStatusMeta, quotesQuery } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const tabs: { status?: QuoteStatus; label: string }[] = [
  { label: 'Semua' },
  { status: 'draft', label: 'Draft' },
  { status: 'sent', label: 'Terkirim' },
  { status: 'accepted', label: 'Disetujui' },
  { status: 'rejected', label: 'Ditolak' },
]

export const Route = createFileRoute('/_app/penawaran/')({
  validateSearch: (search: Record<string, unknown>): { status?: QuoteStatus } =>
    quoteStatuses.includes(search.status as QuoteStatus)
      ? { status: search.status as QuoteStatus }
      : {},
  loaderDeps: ({ search }) => ({ status: search.status }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(quotesQuery(deps.status)),
  component: QuotesPage,
})

const th =
  'border-b border-divider px-5 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground'
const td = 'border-b border-divider px-5 py-3 text-muted-foreground'

function QuotesPage() {
  const { status } = Route.useSearch()
  const { data: quotes } = useSuspenseQuery(quotesQuery(status))
  const today = todayIn()

  return (
    <>
      <PageHeader
        title="Penawaran"
        description={`${quotes.length} penawaran${status ? '' : ' aktif'}`}
        actions={
          <Link to="/penawaran/baru" className={buttonVariants({ variant: 'primary' })}>
            <Plus aria-hidden="true" />
            Buat penawaran
          </Link>
        }
      />

      <nav aria-label="Filter status" className="mb-4 flex gap-1 overflow-x-auto">
        {tabs.map((tab) => (
          <Link
            key={tab.label}
            to="/penawaran"
            search={tab.status ? { status: tab.status } : {}}
            activeOptions={{ includeSearch: true }}
            className="rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground hover:bg-hover hover:text-foreground data-[status=active]:bg-card data-[status=active]:text-foreground data-[status=active]:shadow-card"
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {quotes.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {status
            ? 'Tidak ada penawaran dengan status ini.'
            : 'Belum ada penawaran. Buat penawaran pertama dari tombol di atas.'}
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-divider overflow-hidden sm:hidden">
            {quotes.map((q) => {
              const meta = quoteStatusMeta(q.status, q.validUntil, today)
              return (
                <Link
                  key={q.id}
                  to="/penawaran/$id"
                  params={{ id: q.id }}
                  className="block px-4 py-3 hover:bg-subtle"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-sm font-medium tabular-nums">{q.number}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  <div className="mt-1 truncate text-sm">{q.subject}</div>
                  <div className="mt-1 flex items-baseline justify-between gap-3 text-xs text-faint">
                    <span className="truncate">
                      {q.customerName} · {formatDate(q.issueDate)}
                    </span>
                    <span className="text-sm font-medium whitespace-nowrap text-foreground tabular-nums">
                      {formatRupiah(q.total)}
                    </span>
                  </div>
                </Link>
              )
            })}
          </Card>

          <Card className="hidden overflow-hidden sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      Nomor
                    </th>
                    <th scope="col" className={th}>
                      Pekerjaan
                    </th>
                    <th scope="col" className={th}>
                      Tanggal
                    </th>
                    <th scope="col" className={th}>
                      Berlaku s.d.
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Nilai
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => {
                    const meta = quoteStatusMeta(q.status, q.validUntil, today)
                    return (
                      <tr key={q.id} className="hover:bg-subtle">
                        <td className={cn(td, 'whitespace-nowrap')}>
                          <Link
                            to="/penawaran/$id"
                            params={{ id: q.id }}
                            className="font-medium text-foreground tabular-nums hover:text-accent-foreground"
                          >
                            {q.number}
                          </Link>
                        </td>
                        <td className={td}>
                          <div className="max-w-[380px] truncate text-foreground">{q.subject}</div>
                          <div className="truncate text-xs text-faint">{q.customerName}</div>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap')}>{formatDate(q.issueDate)}</td>
                        <td className={cn(td, 'whitespace-nowrap')}>{formatDate(q.validUntil)}</td>
                        <td
                          className={cn(
                            td,
                            'text-right whitespace-nowrap text-foreground tabular-nums',
                          )}
                        >
                          {formatRupiah(q.total)}
                        </td>
                        <td className={td}>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  )
}
