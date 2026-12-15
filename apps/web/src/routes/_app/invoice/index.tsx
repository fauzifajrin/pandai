import { agingBucketLabel } from '@fabrikasi/core/invoicing'
import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { type InvoiceView, invoiceViews } from '@fabrikasi/core/schemas'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FileSpreadsheet, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { InvoiceTabs } from '@/components/invoice-tabs'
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
  searchToken,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { TabNav, tabLink } from '@/components/tab-nav'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useCustomerName } from '@/lib/customers'
import { downloadXlsx } from '@/lib/excel'
import {
  type InvoiceList,
  invoiceStatusMeta,
  invoicesQuery,
  invoiceViewLabel,
} from '@/lib/invoices'
import { useCan } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const tabs: InvoiceView[] = ['all', 'open', 'overdue', 'draft', 'paid', 'cancelled']

const sorts = [
  { value: 'terbaru', label: 'Terbaru' },
  { value: 'terlama', label: 'Terlama' },
  { value: 'jatuh-tempo', label: 'Jatuh tempo terdekat' },
  { value: 'sisa', label: 'Sisa terbesar' },
  { value: 'nilai', label: 'Nilai terbesar' },
] as const
type Sort = (typeof sorts)[number]['value']

type Search = ListSearch & { view?: InvoiceView; customer?: string; proyek?: string }

export const Route = createFileRoute('/_app/invoice/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    view:
      invoiceViews.includes(search.view as InvoiceView) && search.view !== 'all'
        ? (search.view as InvoiceView)
        : undefined,
    ...listSearch(search),
    customer: searchToken(search.customer),
    proyek: searchToken(search.proyek),
  }),
  loaderDeps: ({ search }) => ({ view: search.view ?? 'all' }),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(invoicesQuery({ view: deps.view })),
  component: InvoicesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 text-muted-foreground first:pl-5 last:pr-5'

type Row = InvoiceList['rows'][number]

function InvoicesPage() {
  const search = Route.useSearch()
  const { view = 'all' } = search
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { data } = useSuspenseQuery(invoicesQuery({ view }))
  const can = useCan()
  const canEdit = can('invoices.edit')
  const range = dateRange(search)
  const filtered = Boolean(search.q || search.customer || search.proyek || range)
  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? (view === 'open' || view === 'overdue' ? 'jatuh-tempo' : 'terbaru')
  const rows = sortRows(
    data.rows.filter(
      (r) =>
        matchesText(search.q, r.number, r.customerName, r.subject, r.projectNumber) &&
        (!search.customer || r.customerId === search.customer) &&
        (!search.proyek || r.projectId === search.proyek) &&
        inDates(r.issueDate, range),
    ),
    sort,
  )
  const customerName = useCustomerName(search.customer)
  const customers = optionsFrom(data.rows, (r) => ({ value: r.customerId, label: r.customerName }))
  const projects = optionsFrom(data.rows, (r) => ({ value: r.projectId, label: r.projectNumber }))
  const { buckets, receivable } = data.summary
  const late30 = sumDecimals([
    buckets.d31_60.amount,
    buckets.d61_90.amount,
    buckets.d90_plus.amount,
  ])
  const late30Count = buckets.d31_60.count + buckets.d61_90.count + buckets.d90_plus.count

  return (
    <>
      <PageHeader
        title="Invoice & piutang"
        description="Tagihan ke customer. Kwitansi terbit otomatis setiap pembayaran dicatat."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportRows(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {canEdit ? (
              <Link to="/invoice/baru" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden="true" />
                Buat invoice
              </Link>
            ) : null}
          </>
        }
      />
      <InvoiceTabs />

      <Card className="mb-5 grid grid-cols-2 divide-divider sm:grid-cols-4 sm:divide-x">
        <Stat label="Total piutang" hint={`${receivable.count} invoice terbuka`}>
          {formatRupiah(receivable.amount)}
        </Stat>
        <Stat label={agingBucketLabel.current} hint={`${buckets.current.count} invoice`}>
          {formatRupiah(buckets.current.amount)}
        </Stat>
        <Stat
          label="Lewat 1–30 hari"
          hint={`${buckets.d1_30.count} invoice`}
          tone={buckets.d1_30.count ? 'warn' : undefined}
        >
          {formatRupiah(buckets.d1_30.amount)}
        </Stat>
        <Stat
          label="Lewat > 30 hari"
          hint={late30Count ? `${late30Count} invoice` : 'Tidak ada'}
          tone={late30Count ? 'err' : undefined}
        >
          {formatRupiah(late30)}
        </Stat>
      </Card>

      <TabNav label="Filter status">
        {tabs.map((tab) => (
          <Link
            key={tab}
            to="/invoice"
            search={(prev) => ({ ...prev, view: tab === 'all' ? undefined : tab })}
            activeOptions={{ includeSearch: true, explicitUndefined: true }}
            className={tabLink}
          >
            {invoiceViewLabel[tab]}
          </Link>
        ))}
      </TabNav>
      <FilterBar>
        <SearchBox
          label="Cari invoice"
          placeholder="Cari nomor, customer, perihal"
          value={search.q}
          onChange={(q) => setSearch({ q })}
        />
        <FilterSelect
          label="Customer"
          allLabel="Semua customer"
          options={customers}
          selectedLabel={customerName}
          value={search.customer}
          onChange={(customer) => setSearch({ customer })}
        />
        {projects.length || search.proyek ? (
          <FilterSelect
            label="Proyek"
            allLabel="Semua proyek"
            options={projects}
            value={search.proyek}
            onChange={(proyek) => setSearch({ proyek })}
          />
        ) : null}
        <PeriodFilter label="Tanggal invoice" value={search} onChange={setSearch} />
        <FilterSelect
          label="Urutkan"
          options={[...sorts]}
          value={sort}
          onChange={(urut) => setSearch({ urut })}
        />
      </FilterBar>
      <FilterSummary
        shown={rows.length}
        total={data.rows.length}
        noun="invoice"
        active={filtered}
        onReset={() =>
          navigate({ search: { view: search.view, urut: search.urut }, replace: true })
        }
      >
        {rows.length ? <InvoiceTotals rows={rows} /> : null}
      </FilterSummary>

      {rows.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {filtered
            ? 'Tidak ada invoice yang cocok dengan filter.'
            : view === 'all'
              ? canEdit
                ? 'Belum ada invoice. Buat dari termin proyek, dari penawaran, atau manual.'
                : 'Belum ada invoice.'
              : 'Tidak ada invoice di filter ini.'}
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-divider overflow-hidden sm:hidden">
            {rows.map((r) => {
              const meta = invoiceStatusMeta(r.displayStatus, r.daysOverdue)
              return (
                <Link
                  key={r.id}
                  to="/invoice/$id"
                  params={{ id: r.id }}
                  className="block px-4 py-3 hover:bg-subtle"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="truncate text-sm font-medium">{r.customerName}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
                    {r.number} · {r.subject}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-3 text-xs text-faint">
                    <span>Jatuh tempo {formatDate(r.dueDate)}</span>
                    <span className="text-sm font-medium whitespace-nowrap text-foreground tabular-nums">
                      {formatRupiah(isOpen(r) ? r.balance : isBilled(r) ? r.amountDue : r.total)}
                    </span>
                  </div>
                </Link>
              )
            })}
          </Card>

          <Card className="hidden overflow-hidden sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      Invoice
                    </th>
                    <th scope="col" className={th}>
                      Tanggal
                    </th>
                    <th scope="col" className={th}>
                      Jatuh tempo
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Ditagih
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Sisa
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                    {canEdit ? (
                      <th scope="col" className={th}>
                        <span className="sr-only">Aksi</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const meta = invoiceStatusMeta(r.displayStatus, r.daysOverdue)
                    return (
                      <tr key={r.id} className="relative hover:bg-subtle">
                        <td className={td}>
                          <Link
                            to="/invoice/$id"
                            params={{ id: r.id }}
                            className="after:absolute after:inset-0 font-medium text-foreground hover:text-accent-foreground"
                          >
                            {r.customerName}
                          </Link>
                          <div className="max-w-[360px] truncate text-xs text-faint">
                            <span className="tabular-nums">{r.number}</span> · {r.subject}
                          </div>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap')}>{formatDate(r.issueDate)}</td>
                        <td className={cn(td, 'whitespace-nowrap')}>{formatDate(r.dueDate)}</td>
                        <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                          {isBilled(r) ? formatRupiah(r.amountDue) : '—'}
                        </td>
                        <td
                          className={cn(
                            td,
                            'text-right whitespace-nowrap text-foreground tabular-nums',
                          )}
                        >
                          {isOpen(r) ? formatRupiah(r.balance) : '—'}
                        </td>
                        <td className={td}>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        {canEdit ? (
                          <td className={cn(td, 'text-right')}>
                            {isOpen(r) || r.status === 'draft' ? (
                              <Link
                                to="/invoice/$id/bayar"
                                params={{ id: r.id }}
                                className={cn(buttonVariants({ size: 'sm' }), 'relative z-10')}
                              >
                                Catat bayar
                              </Link>
                            ) : null}
                          </td>
                        ) : null}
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

const isOpen = (r: Row) => r.status === 'sent' || r.status === 'partial'
/** Issued and not cancelled: what was actually billed. Drafts are not billed yet. */
const isBilled = (r: Row) => isOpen(r) || r.status === 'paid'

function InvoiceTotals({ rows }: { rows: Row[] }) {
  const billed = rows.filter(isBilled)
  const open = rows.filter(isOpen)
  const drafts = rows.filter((r) => r.status === 'draft')
  const parts: ReactNode[] = []
  const amount = (value: string) => (
    <span className="font-medium text-foreground tabular-nums">{formatRupiah(value)}</span>
  )
  if (billed.length) {
    parts.push(
      <span key="billed">Ditagih {amount(sumDecimals(billed.map((r) => r.amountDue)))}</span>,
    )
  }
  if (open.length) {
    parts.push(<span key="open">sisa {amount(sumDecimals(open.map((r) => r.balance)))}</span>)
  }
  if (drafts.length) {
    parts.push(
      <span key="draft">Nilai draft {amount(sumDecimals(drafts.map((r) => r.amountDue)))}</span>,
    )
  }
  if (!parts.length) return null
  return (
    <span>
      {parts.map((p, i) => (
        <span key={(p as { key: string }).key}>
          {i ? ' · ' : ''}
          {p}
        </span>
      ))}
    </span>
  )
}

function sortRows(rows: Row[], sort: Sort) {
  const by: Record<Sort, (a: Row, b: Row) => number> = {
    terbaru: (a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number),
    terlama: (a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number),
    'jatuh-tempo': (a, b) => a.dueDate.localeCompare(b.dueDate),
    sisa: (a, b) => (isOpen(b) ? Number(b.balance) : 0) - (isOpen(a) ? Number(a.balance) : 0),
    nilai: (a, b) => Number(b.amountDue) - Number(a.amountDue),
  }
  return [...rows].sort(by[sort])
}

function exportRows(rows: Row[]) {
  return downloadXlsx(
    'Invoice.xlsx',
    [
      { header: 'Nomor', width: 22 },
      { header: 'Customer', width: 30 },
      { header: 'Perihal', width: 40 },
      { header: 'Proyek', width: 16 },
      { header: 'Tanggal', width: 12 },
      { header: 'Jatuh tempo', width: 12 },
      { header: 'Total', width: 16 },
      { header: 'Ditagih', width: 16 },
      { header: 'Dibayar', width: 16 },
      { header: 'Sisa', width: 16 },
      { header: 'Status', width: 16 },
      { header: 'No. faktur pajak', width: 22 },
    ],
    rows.map((r) => [
      r.number,
      r.customerName,
      r.subject,
      r.projectNumber,
      new Date(`${r.issueDate}T00:00:00Z`),
      new Date(`${r.dueDate}T00:00:00Z`),
      Number(r.total),
      // Drafts and cancelled invoices were never billed: their Total stays, Ditagih and
      // Sisa are blank, so summing the column gives what was actually billed.
      isBilled(r) ? Number(r.amountDue) : null,
      Number(r.paidAmount),
      isBilled(r) ? (isOpen(r) ? Number(r.balance) : 0) : null,
      invoiceStatusMeta(r.displayStatus, r.daysOverdue).label,
      r.taxInvoiceNumber,
    ]),
  )
}

function Stat({
  label,
  hint,
  tone,
  children,
}: {
  label: string
  hint: string
  tone?: 'warn' | 'err'
  children: ReactNode
}) {
  return (
    <div className="px-5 py-3.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          'mt-0.5 text-[17px] font-semibold tracking-[-0.01em] tabular-nums',
          tone === 'warn' && 'text-warn',
          tone === 'err' && 'text-err',
        )}
      >
        {children}
      </div>
      <div className="mt-0.5 text-xs text-faint">{hint}</div>
    </div>
  )
}
