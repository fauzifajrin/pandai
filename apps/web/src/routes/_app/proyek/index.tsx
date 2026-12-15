import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { type ProjectStatus, type ProjectView, projectViews } from '@fabrikasi/core/schemas'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, FileSpreadsheet, Plus } from 'lucide-react'
import { ProgressBar } from '@/components/field-updates'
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
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { downloadXlsx } from '@/lib/excel'
import { useCan } from '@/lib/me'
import {
  convertibleQuotesQuery,
  daysLate,
  type ProjectList,
  projectStatusMeta,
  projectsQuery,
} from '@/lib/projects'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const tabs: { view: ProjectView; label: string }[] = [
  { view: 'active', label: 'Berjalan' },
  { view: 'done', label: 'Selesai' },
  { view: 'closed', label: 'Ditutup' },
  { view: 'all', label: 'Semua' },
]

const emptyText: Record<ProjectView, string> = {
  active: 'Tidak ada proyek yang sedang berjalan.',
  done: 'Belum ada proyek yang selesai atau dalam masa retensi.',
  closed: 'Belum ada proyek yang ditutup atau dibatalkan.',
  all: 'Belum ada proyek. Buat dari penawaran yang disetujui, atau manual dari PO pelanggan.',
}

const sorts = [
  { value: 'target', label: 'Target terdekat' },
  { value: 'terbaru', label: 'Terbaru' },
  { value: 'mulai', label: 'Mulai terbaru' },
  { value: 'nilai', label: 'Nilai terbesar' },
] as const
type Sort = (typeof sorts)[number]['value']

/** A stage, or the running jobs past their target date. */
type Stage = ProjectStatus | 'terlambat'
const stages = [...(Object.keys(projectStatusMeta) as ProjectStatus[]), 'terlambat'] as const

/** A customer name from the URL: project rows carry the name, not an id. */
const searchName = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.slice(0, 120) : undefined

type Search = ListSearch & { view?: ProjectView; customer?: string; tahap?: Stage }

export const Route = createFileRoute('/_app/proyek/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    view:
      projectViews.includes(search.view as ProjectView) && search.view !== 'active'
        ? (search.view as ProjectView)
        : undefined,
    ...listSearch(search),
    customer: searchName(search.customer),
    tahap: searchOneOf(search.tahap, stages),
  }),
  loaderDeps: ({ search }) => ({ view: search.view ?? 'active' }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(projectsQuery(deps.view)),
  component: ProjectsPage,
})

const th =
  'border-b border-divider px-5 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground'
const td = 'border-b border-divider px-5 py-3 text-muted-foreground'

function TargetDate({ date, late }: { date: string | null; late: number }) {
  if (!date) return <span className="text-faint">—</span>
  return (
    <span className={cn(late > 0 && 'font-medium text-err')}>
      {formatDate(date)}
      {late > 0 ? <span className="block text-xs font-normal">lewat {late} hari</span> : null}
    </span>
  )
}

function ProjectsPage() {
  const search = Route.useSearch()
  const { view = 'active' } = search
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { data: all } = useSuspenseQuery(projectsQuery(view))
  const today = todayIn()
  const can = useCan()
  const canEdit = can('projects.edit')
  const showValue = can('projects.value')
  const range = dateRange(search)
  const filtered = Boolean(search.q || search.customer || search.tahap || range)
  const sortOptions = sorts.filter((s) => s.value !== 'nilai' || showValue)
  const sort: Sort =
    searchOneOf(
      search.urut,
      sortOptions.map((s) => s.value),
    ) ?? (view === 'active' ? 'target' : 'terbaru')
  const projects = sortRows(
    all.filter(
      (p) =>
        matchesText(search.q, p.number, p.name, p.customerName, p.location) &&
        (!search.customer || p.customerName === search.customer) &&
        (!search.tahap ||
          (search.tahap === 'terlambat' ? daysLate(p, today) > 0 : p.status === search.tahap)) &&
        inDates(p.startDate, range),
    ),
    sort,
  )
  const customers = optionsFrom(all, (p) => ({ value: p.customerName, label: p.customerName }))
  const stageOptions = [
    ...optionsFrom(all, (p) => ({ value: p.status, label: projectStatusMeta[p.status].label })),
    ...(all.some((p) => daysLate(p, today) > 0)
      ? [{ value: 'terlambat', label: 'Lewat target' }]
      : []),
  ]

  return (
    <>
      <PageHeader
        title="Proyek"
        description={`${all.length} proyek${view === 'active' ? ' berjalan' : ''}`}
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportProjects(projects, showValue)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {canEdit ? (
              <Link to="/proyek/baru" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden="true" />
                Buat proyek
              </Link>
            ) : null}
          </>
        }
      />

      {view === 'active' && canEdit && can('quotes.view') ? <ReadyQuotes /> : null}

      <TabNav label="Filter tahap">
        {tabs.map((tab) => (
          <Link
            key={tab.view}
            to="/proyek"
            search={(prev) => ({
              ...prev,
              view: tab.view === 'active' ? undefined : tab.view,
              // Stages differ per tab, so a picked stage doesn't carry over.
              tahap: undefined,
            })}
            activeOptions={{ includeSearch: true, explicitUndefined: true }}
            className={tabLink}
          >
            {tab.label}
          </Link>
        ))}
      </TabNav>
      <FilterBar>
        <SearchBox
          label="Cari proyek"
          placeholder="Cari nomor, nama, customer, lokasi"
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
        {stageOptions.length > 1 || search.tahap ? (
          <FilterSelect
            label="Tahap"
            allLabel="Semua tahap"
            options={stageOptions}
            value={search.tahap}
            onChange={(tahap) => setSearch({ tahap: tahap as Stage | undefined })}
          />
        ) : null}
        <PeriodFilter label="Tanggal mulai" value={search} onChange={setSearch} />
        <FilterSelect
          label="Urutkan"
          options={[...sortOptions]}
          value={sort}
          onChange={(urut) => setSearch({ urut })}
        />
      </FilterBar>
      <FilterSummary
        shown={projects.length}
        total={all.length}
        noun="proyek"
        active={filtered}
        onReset={() =>
          navigate({ search: { view: search.view, urut: search.urut }, replace: true })
        }
      >
        {showValue && projects.length ? (
          <span>
            Nilai kontrak{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(sumDecimals(projects.map((p) => p.total ?? '0')))}
            </span>
          </span>
        ) : null}
      </FilterSummary>

      {projects.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {filtered ? 'Tidak ada proyek yang cocok dengan filter.' : emptyText[view]}
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-divider overflow-hidden sm:hidden">
            {projects.map((p) => {
              const meta = projectStatusMeta[p.status]
              const late = daysLate(p, today)
              return (
                <Link
                  key={p.id}
                  to="/proyek/$id"
                  params={{ id: p.id }}
                  className="block px-4 py-3 hover:bg-subtle"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 truncate text-sm font-medium">{p.name}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-faint">
                    {p.number} · {p.customerName}
                  </div>
                  <Percent value={p.percent} />
                  <div className="mt-1 flex items-baseline justify-between gap-3 text-xs">
                    <span className={cn(late > 0 ? 'font-medium text-err' : 'text-faint')}>
                      {p.targetDate
                        ? `Target ${formatDate(p.targetDate)}${late > 0 ? ` · lewat ${late} hari` : ''}`
                        : 'Tanpa target'}
                    </span>
                    {p.total !== null && (
                      <span className="text-sm font-medium whitespace-nowrap text-foreground tabular-nums">
                        {formatRupiah(p.total)}
                      </span>
                    )}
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
                      Proyek
                    </th>
                    <th scope="col" className={th}>
                      Target selesai
                    </th>
                    {showValue && (
                      <th scope="col" className={cn(th, 'text-right')}>
                        Nilai kontrak
                      </th>
                    )}
                    <th scope="col" className={th}>
                      Tahap
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => {
                    const meta = projectStatusMeta[p.status]
                    return (
                      <tr key={p.id} className="relative hover:bg-subtle">
                        <td className={cn(td, 'whitespace-nowrap')}>
                          <Link
                            to="/proyek/$id"
                            params={{ id: p.id }}
                            className="after:absolute after:inset-0 font-medium text-foreground tabular-nums hover:text-accent-foreground"
                          >
                            {p.number}
                          </Link>
                        </td>
                        <td className={td}>
                          <div className="max-w-[380px] truncate text-foreground">{p.name}</div>
                          <div className="truncate text-xs text-faint">
                            {p.customerName}
                            {p.location ? ` · ${p.location}` : ''}
                          </div>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap')}>
                          <TargetDate date={p.targetDate} late={daysLate(p, today)} />
                        </td>
                        {p.total !== null && (
                          <td
                            className={cn(
                              td,
                              'text-right whitespace-nowrap text-foreground tabular-nums',
                            )}
                          >
                            {formatRupiah(p.total)}
                          </td>
                        )}
                        <td className={td}>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                          <Percent value={p.percent} />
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

/** Accepted quotes without a project, so starting the job is one click away. */
function ReadyQuotes() {
  const { data: quotes } = useQuery(convertibleQuotesQuery)
  if (!quotes || quotes.length === 0) return null

  return (
    <Card className="mb-5 overflow-hidden">
      <CardHeader className="block">
        <CardTitle>Siap dijadikan proyek</CardTitle>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {quotes.length} penawaran sudah disetujui pelanggan dan belum punya proyek.
        </p>
      </CardHeader>
      <ul className="divide-y divide-divider">
        {quotes.map((q) => (
          <li key={q.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <div className="truncate text-sm font-medium">{q.subject}</div>
              <div className="truncate text-xs text-faint">
                <Link
                  to="/penawaran/$id"
                  params={{ id: q.id }}
                  className="tabular-nums hover:text-foreground"
                >
                  {q.number}
                </Link>{' '}
                · {q.customerName}
              </div>
            </div>
            <span className="text-sm font-medium tabular-nums">{formatRupiah(q.total)}</span>
            <Link
              to="/proyek/baru"
              search={{ quote: q.id }}
              className={buttonVariants({ size: 'sm' })}
            >
              Buat proyek
              <ArrowRight aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

type ProjectRow = ProjectList[number]

function sortRows(rows: ProjectRow[], sort: Sort) {
  // Dates sort as text; a missing one goes last either way.
  const late = (value: string | null) => value ?? '9999-12-31'
  const early = (value: string | null) => value ?? '0000-01-01'
  const by: Record<Sort, (a: ProjectRow, b: ProjectRow) => number> = {
    target: (a, b) => late(a.targetDate).localeCompare(late(b.targetDate)),
    terbaru: (a, b) => b.number.localeCompare(a.number, 'id', { numeric: true }),
    mulai: (a, b) => early(b.startDate).localeCompare(early(a.startDate)),
    nilai: (a, b) => Number(b.total ?? 0) - Number(a.total ?? 0),
  }
  return [...rows].sort(by[sort])
}

function exportProjects(rows: ProjectRow[], showValue: boolean) {
  const date = (value: string | null) => (value ? new Date(`${value}T00:00:00Z`) : null)
  return downloadXlsx(
    'Proyek.xlsx',
    [
      { header: 'Nomor', width: 14 },
      { header: 'Proyek', width: 34 },
      { header: 'Customer', width: 30 },
      { header: 'Lokasi', width: 26 },
      { header: 'Tahap', width: 14 },
      { header: 'Mulai', width: 12 },
      { header: 'Target selesai', width: 12 },
      ...(showValue ? [{ header: 'Nilai (termasuk PPN)', width: 16 }] : []),
    ],
    rows.map((p) => [
      p.number,
      p.name,
      p.customerName,
      p.location,
      projectStatusMeta[p.status].label,
      date(p.startDate),
      date(p.targetDate),
      ...(showValue ? [p.total === null ? null : Number(p.total)] : []),
    ]),
  )
}

/** Latest percent reported from the field, when there is one. */
function Percent({ value }: { value: number | null }) {
  if (value === null) return null
  return (
    <div className="mt-1.5 flex items-center gap-2 text-xs text-faint tabular-nums">
      <ProgressBar percent={value} className="h-1.5 w-16" />
      {value}%
    </div>
  )
}
