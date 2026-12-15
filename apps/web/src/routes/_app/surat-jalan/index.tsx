import { deliveryStatuses } from '@fabrikasi/core/handover'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FileSpreadsheet, Plus } from 'lucide-react'
import { HandoverTabs } from '@/components/handover-tabs'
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
import { PlanNotice } from '@/components/plan-notice'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { downloadXlsx } from '@/lib/excel'
import { type DeliveryList, deliveriesQuery, deliveryStatusMeta } from '@/lib/handovers'
import { useCan, useFeature } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const sorts = [
  { value: 'terbaru', label: 'Terbaru' },
  { value: 'terlama', label: 'Terlama' },
] as const
type Sort = (typeof sorts)[number]['value']

/** A customer name from the URL: surat jalan rows carry the name, not an id. */
const searchName = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.slice(0, 120) : undefined

type Search = ListSearch & {
  status?: (typeof deliveryStatuses)[number]
  customer?: string
  proyek?: string
}

export const Route = createFileRoute('/_app/surat-jalan/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...listSearch(search),
    status: searchOneOf(search.status, deliveryStatuses),
    customer: searchName(search.customer),
    proyek: searchToken(search.proyek),
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(deliveriesQuery()),
  component: DeliveriesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 text-muted-foreground first:pl-5 last:pr-5'

type Row = DeliveryList[number]

function DeliveriesPage() {
  const { data } = useSuspenseQuery(deliveriesQuery())
  const can = useCan()
  const handovers = useFeature('handovers')
  const canEdit = can('documents.edit') && handovers
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const range = dateRange(search)
  const filtered = Boolean(search.q || search.status || search.customer || search.proyek || range)
  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'terbaru'
  const rows = data.filter(
    (r) =>
      matchesText(
        search.q,
        r.number,
        r.customerName,
        r.project.number,
        r.project.name,
        r.vehicle,
        r.shipTo,
      ) &&
      (!search.status || r.status === search.status) &&
      (!search.customer || r.customerName === search.customer) &&
      (!search.proyek || r.project.id === search.proyek) &&
      inDates(r.date, range),
  )
  // The server sends newest first.
  if (sort === 'terlama') rows.reverse()
  const statuses = optionsFrom(data, (r) => ({
    value: r.status,
    label: deliveryStatusMeta(r.status).label,
  }))
  const customers = optionsFrom(data, (r) => ({ value: r.customerName, label: r.customerName }))
  const projects = optionsFrom(data, (r) => ({
    value: r.project.id,
    label: `${r.project.number} · ${r.project.name}`,
  }))

  return (
    <>
      <PageHeader
        title="Surat jalan & BAST"
        description="Bukti barang dikirim dan pekerjaan diserahterimakan ke customer."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportRows(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              {handovers ? null : <PlanNotice feature="handovers" />}
              Export Excel
            </Button>
            {canEdit ? (
              <Link to="/surat-jalan/baru" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden="true" />
                Buat surat jalan
              </Link>
            ) : null}
          </>
        }
      />
      <HandoverTabs />
      <FilterBar>
        <SearchBox
          label="Cari surat jalan"
          placeholder="Cari nomor, customer, proyek, kendaraan"
          value={search.q}
          onChange={(q) => setSearch({ q })}
        />
        {statuses.length > 1 || search.status ? (
          <FilterSelect
            label="Status"
            allLabel="Semua status"
            options={statuses}
            value={search.status}
            onChange={(status) => setSearch({ status: status as Search['status'] })}
          />
        ) : null}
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
        {projects.length || search.proyek ? (
          <FilterSelect
            label="Proyek"
            allLabel="Semua proyek"
            options={projects}
            value={search.proyek}
            onChange={(proyek) => setSearch({ proyek })}
          />
        ) : null}
        <PeriodFilter label="Tanggal kirim" value={search} onChange={setSearch} />
        <FilterSelect
          label="Urutkan"
          options={[...sorts]}
          value={sort}
          onChange={(urut) => setSearch({ urut })}
        />
      </FilterBar>
      <FilterSummary
        shown={rows.length}
        total={data.length}
        noun="surat jalan"
        active={filtered}
        onReset={() => navigate({ search: { urut: search.urut }, replace: true })}
      />

      {rows.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {filtered
            ? 'Tidak ada surat jalan yang cocok dengan filter.'
            : canEdit
              ? 'Belum ada surat jalan. Buat dari halaman proyek saat barang siap dikirim.'
              : 'Belum ada surat jalan.'}
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-divider overflow-hidden sm:hidden">
            {rows.map((r) => {
              const meta = deliveryStatusMeta(r.status)
              return (
                <Link
                  key={r.id}
                  to="/surat-jalan/$id"
                  params={{ id: r.id }}
                  className="block px-4 py-3 hover:bg-subtle"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="truncate text-sm font-medium">{r.customerName}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
                    {r.number} · {r.project.name}
                  </div>
                  <div className="mt-1 text-xs text-faint">
                    {formatDate(r.date)} · {r.itemCount} barang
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
                      Surat jalan
                    </th>
                    <th scope="col" className={th}>
                      Proyek
                    </th>
                    <th scope="col" className={th}>
                      Tanggal
                    </th>
                    <th scope="col" className={th}>
                      Diterima
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const meta = deliveryStatusMeta(r.status)
                    return (
                      <tr key={r.id} className="relative hover:bg-subtle">
                        <td className={td}>
                          <Link
                            to="/surat-jalan/$id"
                            params={{ id: r.id }}
                            className="after:absolute after:inset-0 font-medium text-foreground tabular-nums hover:text-accent-foreground"
                          >
                            {r.number}
                          </Link>
                          <div className="max-w-[280px] truncate text-xs text-faint">
                            {r.customerName} · {r.itemCount} barang
                          </div>
                        </td>
                        <td className={td}>
                          <Link
                            to="/proyek/$id"
                            params={{ id: r.project.id }}
                            className="relative z-10 tabular-nums hover:text-accent-foreground"
                          >
                            {r.project.number}
                          </Link>
                          <div className="max-w-[260px] truncate text-xs text-faint">
                            {r.project.name}
                          </div>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap')}>{formatDate(r.date)}</td>
                        <td className={td}>
                          {r.receivedDate ? (
                            <>
                              <div className="whitespace-nowrap">{formatDate(r.receivedDate)}</div>
                              <div className="text-xs text-faint">{r.receivedBy}</div>
                            </>
                          ) : (
                            '—'
                          )}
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

function exportRows(rows: Row[]) {
  const date = (value: string | null) => (value ? new Date(`${value}T00:00:00Z`) : null)
  return downloadXlsx(
    'Surat jalan.xlsx',
    [
      { header: 'Nomor', width: 22 },
      { header: 'Tanggal', width: 12 },
      { header: 'Customer', width: 30 },
      { header: 'Proyek', width: 16 },
      { header: 'Nama proyek', width: 32 },
      { header: 'Alamat kirim', width: 36 },
      { header: 'Kendaraan', width: 22 },
      { header: 'Jumlah barang', width: 10, format: '0' },
      { header: 'Diterima oleh', width: 20 },
      { header: 'Tanggal terima', width: 12 },
      { header: 'Status', width: 12 },
    ],
    rows.map((r) => [
      r.number,
      date(r.date),
      r.customerName,
      r.project.number,
      r.project.name,
      r.shipTo,
      r.vehicle,
      r.itemCount,
      r.receivedBy,
      date(r.receivedDate),
      deliveryStatusMeta(r.status).label,
    ]),
  )
}
