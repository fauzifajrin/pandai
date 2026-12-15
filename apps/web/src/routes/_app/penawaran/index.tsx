import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { type QuoteStatus, quoteStatuses } from '@fabrikasi/core/schemas'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FileSpreadsheet, Plus } from 'lucide-react'
import {
  dateRange,
  FilterBar,
  FilterSelect,
  FilterSummary,
  inDates,
  type ListSearch,
  listSearch,
  matchesText,
  optionsFrom,
  PeriodFilter,
  SearchBox,
  searchOneOf,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { TabNav, tabLink } from '@/components/tab-nav'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { downloadXlsx } from '@/lib/excel'
import { useCan } from '@/lib/me'
import { formatDate, type QuoteList, quoteStatusMeta, quotesQuery } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const tabs: { status?: QuoteStatus; label: string }[] = [
  { label: 'Semua' },
  { status: 'draft', label: 'Draft' },
  { status: 'sent', label: 'Terkirim' },
  { status: 'accepted', label: 'Disetujui' },
  { status: 'rejected', label: 'Ditolak' },
]

const sorts = [
  { value: 'terbaru', label: 'Terbaru' },
  { value: 'terlama', label: 'Terlama' },
  { value: 'nilai', label: 'Nilai terbesar' },
  { value: 'berlaku', label: 'Masa berlaku terdekat' },
] as const
type Sort = (typeof sorts)[number]['value']

/** The list carries customer names, not ids, so the filter keeps the name. */
const searchName = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : undefined

const validities = [
  { value: 'masih', label: 'Masih berlaku' },
  { value: 'lewat', label: 'Kedaluwarsa' },
] as const
type Validity = (typeof validities)[number]['value']

type Search = ListSearch & { status?: QuoteStatus; customer?: string; berlaku?: Validity }

export const Route = createFileRoute('/_app/penawaran/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    status: quoteStatuses.includes(search.status as QuoteStatus)
      ? (search.status as QuoteStatus)
      : undefined,
    ...listSearch(search),
    customer: searchName(search.customer),
    berlaku: searchOneOf(
      search.berlaku,
      validities.map((v) => v.value),
    ),
  }),
  loaderDeps: ({ search }) => ({ status: search.status }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(quotesQuery(deps.status)),
  component: QuotesPage,
})

const th =
  'border-b border-divider px-5 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground'
const td = 'border-b border-divider px-5 py-3 text-muted-foreground'

function QuotesPage() {
  const search = Route.useSearch()
  const { status } = search
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { data: all } = useSuspenseQuery(quotesQuery(status))
  const today = todayIn()
  const can = useCan()
  const range = dateRange(search)
  // Only a sent quote waits for an answer, so only it can still be valid or have expired.
  const berlaku = !status || status === 'sent' ? search.berlaku : undefined
  const filtered = Boolean(search.q || search.customer || berlaku || range)
  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'terbaru'
  const quotes = sortRows(
    all.filter(
      (q) =>
        matchesText(search.q, q.number, q.subject, q.customerName) &&
        (!search.customer || q.customerName === search.customer) &&
        (!berlaku || (q.status === 'sent' && (berlaku === 'masih') === q.validUntil >= today)) &&
        inDates(q.issueDate, range),
    ),
    sort,
  )
  const customers = optionsFrom(all, (q) => ({ value: q.customerName, label: q.customerName }))

  return (
    <>
      <PageHeader
        title="Penawaran"
        description={`${all.length} penawaran`}
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportQuotes(quotes, today)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {can('quotes.edit') ? (
              <Link to="/penawaran/baru" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden="true" />
                Buat penawaran
              </Link>
            ) : null}
          </>
        }
      />

      <TabNav label="Filter status">
        {tabs.map((tab) => (
          <Link
            key={tab.label}
            to="/penawaran"
            search={(prev) => ({ ...prev, status: tab.status })}
            activeOptions={{ includeSearch: true, explicitUndefined: true }}
            className={tabLink}
          >
            {tab.label}
          </Link>
        ))}
      </TabNav>
      <FilterBar>
        <SearchBox
          label="Cari penawaran"
          placeholder="Cari nomor, pekerjaan, customer"
          value={search.q}
          onChange={(q) => setSearch({ q })}
        />
        {customers.length || search.customer ? (
          <FilterSelect
            label="Customer"
            allLabel="Semua customer"
            options={customers}
            selectedLabel={search.customer}
            value={search.customer}
            onChange={(customer) => setSearch({ customer })}
          />
        ) : null}
        <PeriodFilter label="Tanggal penawaran" value={search} onChange={setSearch} />
        {!status || status === 'sent' ? (
          <FilterSelect
            label="Masa berlaku"
            allLabel="Semua masa berlaku"
            options={[...validities]}
            value={berlaku}
            onChange={(v) => setSearch({ berlaku: v as Validity | undefined })}
          />
        ) : null}
        <FilterSelect
          label="Urutkan"
          options={[...sorts]}
          value={sort}
          onChange={(urut) => setSearch({ urut })}
        />
      </FilterBar>
      <FilterSummary
        shown={quotes.length}
        total={all.length}
        noun="penawaran"
        active={filtered}
        onReset={() => navigate({ search: { status, urut: search.urut }, replace: true })}
      >
        {quotes.length ? (
          <span>
            Nilai{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(sumDecimals(quotes.map((q) => q.total)))}
            </span>
          </span>
        ) : null}
      </FilterSummary>

      {quotes.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {filtered
            ? 'Tidak ada penawaran yang cocok dengan filter.'
            : status
              ? 'Tidak ada penawaran dengan status ini.'
              : can('quotes.edit')
                ? 'Belum ada penawaran. Buat penawaran pertama dari tombol di atas.'
                : 'Belum ada penawaran.'}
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
                      <tr key={q.id} className="relative hover:bg-subtle">
                        <td className={cn(td, 'whitespace-nowrap')}>
                          <Link
                            to="/penawaran/$id"
                            params={{ id: q.id }}
                            className="after:absolute after:inset-0 font-medium text-foreground tabular-nums hover:text-accent-foreground"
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

type QuoteRow = QuoteList[number]

function sortRows(rows: QuoteRow[], sort: Sort) {
  const by: Record<Sort, (a: QuoteRow, b: QuoteRow) => number> = {
    terbaru: (a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number),
    terlama: (a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number),
    nilai: (a, b) => Number(b.total) - Number(a.total),
    berlaku: (a, b) => a.validUntil.localeCompare(b.validUntil),
  }
  return [...rows].sort(by[sort])
}

function exportQuotes(rows: QuoteRow[], today: string) {
  const date = (value: string) => new Date(`${value}T00:00:00Z`)
  return downloadXlsx(
    'Penawaran.xlsx',
    [
      { header: 'Nomor', width: 26 },
      { header: 'Tanggal', width: 12 },
      { header: 'Berlaku sampai', width: 12 },
      { header: 'Customer', width: 30 },
      { header: 'Perihal', width: 36 },
      { header: 'Total', width: 16 },
      { header: 'Status', width: 14 },
    ],
    rows.map((q) => [
      q.number,
      date(q.issueDate),
      date(q.validUntil),
      q.customerName,
      q.subject,
      Number(q.total),
      quoteStatusMeta(q.status, q.validUntil, today).label,
    ]),
  )
}
