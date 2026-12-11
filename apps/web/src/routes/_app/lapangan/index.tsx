import { todayIn } from '@fabrikasi/core/numbering'
import { daysBetween } from '@fabrikasi/core/plans'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { AlertTriangle, ChevronRight, MapPin } from 'lucide-react'
import { ProgressBar } from '@/components/field-updates'
import {
  FilterBar,
  FilterSelect,
  FilterSummary,
  matchesText,
  optionsFrom,
  SearchBox,
  searchOneOf,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { type FieldProject, fieldProjectsQuery } from '@/lib/field'
import { requireCan } from '@/lib/me'
import { daysLate, projectStatusMeta } from '@/lib/projects'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

/** What still needs a look on site. */
const needs = {
  belum: { label: 'Belum dilaporkan hari ini', test: (p, today) => p.lastUpdate?.date !== today },
  kendala: { label: 'Ada kendala', test: (p) => Boolean(p.lastUpdate?.issues) },
  terlambat: { label: 'Lewat target', test: (p, today) => daysLate(p, today) > 0 },
} satisfies Record<string, { label: string; test: (p: FieldProject, today: string) => boolean }>
type Need = keyof typeof needs
const needKeys = Object.keys(needs) as Need[]

type Search = { q?: string; perlu?: Need; tahap?: FieldProject['status'] }

export const Route = createFileRoute('/_app/lapangan/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    q: typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 100) : undefined,
    perlu: searchOneOf(search.perlu, needKeys),
    tahap: searchOneOf(search.tahap, Object.keys(projectStatusMeta) as FieldProject['status'][]),
  }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'projects.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(fieldProjectsQuery),
  component: FieldPage,
})

function FieldPage() {
  const { data: all } = useSuspenseQuery(fieldProjectsQuery)
  const today = todayIn()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const filtered = Boolean(search.q || search.perlu || search.tahap)
  const projects = all.filter(
    (p) =>
      matchesText(search.q, p.name, p.number, p.customerName, p.location) &&
      (!search.perlu || needs[search.perlu].test(p, today)) &&
      (!search.tahap || p.status === search.tahap),
  )
  const stages = optionsFrom(all, (p) => ({
    value: p.status,
    label: projectStatusMeta[p.status].label,
  }))

  return (
    <>
      <PageHeader
        title="Lapangan"
        description="Proyek yang sedang jalan. Pilih proyek untuk lapor progress, kendala, dan foto hari ini."
      />
      {all.length > 0 ? (
        <>
          <FilterBar>
            <SearchBox
              label="Cari proyek"
              placeholder="Cari proyek, customer, lokasi"
              value={search.q}
              onChange={(q) => setSearch({ q })}
            />
            <FilterSelect
              label="Perlu dicek"
              allLabel="Semua proyek"
              options={needKeys.map((key) => ({ value: key, label: needs[key].label }))}
              value={search.perlu}
              onChange={(perlu) => setSearch({ perlu: perlu as Need | undefined })}
            />
            {stages.length > 1 || search.tahap ? (
              <FilterSelect
                label="Tahap"
                allLabel="Semua tahap"
                options={stages}
                value={search.tahap}
                onChange={(tahap) => setSearch({ tahap: tahap as Search['tahap'] })}
              />
            ) : null}
          </FilterBar>
          <FilterSummary
            shown={projects.length}
            total={all.length}
            noun="proyek"
            active={filtered}
            onReset={() => navigate({ search: {}, replace: true })}
          />
        </>
      ) : null}
      {projects.length === 0 ? (
        <Card>
          <p className="px-5 py-10 text-center text-muted-foreground">
            {filtered
              ? 'Tidak ada proyek yang cocok dengan filter.'
              : 'Belum ada proyek yang sedang dikerjakan.'}
          </p>
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {projects.map((p) => {
            const meta = projectStatusMeta[p.status]
            const late = daysLate(p, today)
            const reportedToday = p.lastUpdate?.date === today
            return (
              <li key={p.id}>
                <Link
                  to="/lapangan/$id"
                  params={{ id: p.id }}
                  className="flex h-full flex-col gap-3 rounded-xl border border-chrome bg-card p-4 text-foreground no-underline shadow-card hover:border-input"
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="truncate text-xs text-faint">
                        {p.number} · {p.customerName}
                      </div>
                    </div>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  {p.location ? (
                    <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                      <MapPin className="size-3.5 flex-none" aria-hidden="true" />
                      <span className="truncate">{p.location}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center gap-3">
                    <ProgressBar percent={p.percent} className="flex-1" />
                    <span className="w-10 text-right text-sm font-semibold tabular-nums">
                      {p.percent === null ? '—' : `${p.percent}%`}
                    </span>
                  </div>
                  {p.lastUpdate?.issues ? (
                    <p className="flex gap-2 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">
                      <AlertTriangle className="mt-0.5 size-3.5 flex-none" aria-hidden="true" />
                      <span className="line-clamp-2">{p.lastUpdate.issues}</span>
                    </p>
                  ) : null}
                  <div className="mt-auto flex items-center justify-between gap-3 text-xs">
                    <span className={cn(reportedToday ? 'text-ok' : 'text-faint')}>
                      {p.lastUpdate
                        ? `${reportAge(p.lastUpdate.date, today)} · ${p.lastUpdate.actorName}`
                        : 'Belum ada laporan'}
                    </span>
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      {p.targetDate ? (
                        <span className={cn(late > 0 ? 'font-medium text-err' : 'text-faint')}>
                          {late > 0 ? `Lewat ${late} hari` : `Target ${formatDate(p.targetDate)}`}
                        </span>
                      ) : null}
                      <ChevronRight className="size-4 text-faint" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function reportAge(date: string, today: string) {
  const days = daysBetween(date, today)
  if (days <= 0) return 'Dilaporkan hari ini'
  if (days === 1) return 'Laporan terakhir kemarin'
  return `Laporan terakhir ${days} hari lalu`
}
