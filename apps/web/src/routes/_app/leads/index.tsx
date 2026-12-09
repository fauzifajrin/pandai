import { formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type { LeadData, LeadStage } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { emptyLead, LeadForm } from '@/components/lead-form'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import {
  followUpDue,
  type LeadRow,
  type LeadView,
  leadPipeline,
  leadQuery,
  leadSourceLabel,
  leadStageMeta,
  leadsQuery,
  leadTitle,
} from '@/lib/leads'
import { requireCan, useCan } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const views: { value: LeadView; label: string }[] = [
  { value: 'open', label: 'Aktif' },
  { value: 'closed', label: 'Selesai' },
  { value: 'all', label: 'Semua' },
]

export const Route = createFileRoute('/_app/leads/')({
  validateSearch: (search: Record<string, unknown>): { view?: LeadView; tahap?: LeadStage } => ({
    view: views.some((v) => v.value === search.view) ? (search.view as LeadView) : undefined,
    tahap:
      typeof search.tahap === 'string' && search.tahap in leadStageMeta
        ? (search.tahap as LeadStage)
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ view: search.view ?? 'open' }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'leads.view'),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(leadsQuery(deps.view)),
  component: LeadsPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function LeadsPage() {
  const { view = 'open', tahap } = Route.useSearch()
  const { data } = useSuspenseQuery(leadsQuery(view))
  const navigate = useNavigate({ from: Route.fullPath })
  const queryClient = useQueryClient()
  const can = useCan()
  const canEdit = can('leads.edit')
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const today = todayIn()

  const create = useMutation({
    mutationFn: async (json: LeadData) => (await ok(client.api.leads.$post({ json }))).json(),
    onSuccess: async (lead) => {
      queryClient.setQueryData(leadQuery(lead.id).queryKey, lead)
      await queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })
      setAdding(false)
      await navigate({ to: '/leads/$id', params: { id: lead.id } })
    },
  })

  const needle = q.trim().toLowerCase()
  const rows = data.rows.filter(
    (l) =>
      (!tahap || l.stage === tahap) &&
      (!needle ||
        [l.name, l.company, l.phone, l.jobType, l.location]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle)),
  )
  const openValue = data.rows
    .filter((l) => l.stage !== 'won' && l.stage !== 'lost')
    .reduce((sum, l) => sum + Number(l.quote?.total ?? l.estimatedValue ?? 0), 0)

  return (
    <>
      <PageHeader
        title="Leads"
        description="Calon proyek dari WhatsApp, telepon, atau website. Catat sejak pertama kali ditanya harga, ikuti sampai jadi penawaran."
        actions={
          canEdit && !adding ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Tambah lead
            </Button>
          ) : null
        }
      />

      {adding ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Lead baru</CardTitle>
          </CardHeader>
          <LeadForm
            defaultValues={emptyLead}
            submitLabel="Simpan lead"
            pending={create.isPending}
            error={create.error?.message}
            onSubmit={(json) => create.mutate(json)}
            onCancel={() => setAdding(false)}
          />
        </Card>
      ) : null}

      <Card className="mb-5 overflow-hidden">
        <div className="grid grid-cols-2 divide-divider sm:grid-cols-5 sm:divide-x [&>*]:border-divider max-sm:[&>*]:border-b">
          {leadPipeline.map((stage) => {
            const active = tahap === stage
            return (
              <Link
                key={stage}
                to="/leads"
                search={{
                  view: stage === 'won' ? 'closed' : view === 'closed' ? undefined : view,
                  tahap: active ? undefined : stage,
                }}
                aria-pressed={active}
                className={cn(
                  'group grid gap-0.5 px-5 py-3.5 no-underline hover:bg-subtle',
                  active && 'bg-accent hover:bg-accent',
                )}
              >
                <span className="text-xs text-muted-foreground">{leadStageMeta[stage].label}</span>
                <span className="text-xl font-semibold tabular-nums text-foreground">
                  {data.counts[stage] ?? 0}
                </span>
              </Link>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-divider px-5 py-2.5 text-[13px] text-muted-foreground">
          <span>
            Nilai pipeline aktif{' '}
            <strong className="font-semibold text-foreground tabular-nums">
              {formatRupiah(String(openValue))}
            </strong>
          </span>
          <Link
            to="/leads"
            search={{ view: 'closed', tahap: tahap === 'lost' ? undefined : 'lost' }}
            className="hover:text-foreground"
          >
            Kalah: {data.counts.lost ?? 0}
          </Link>
        </div>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari lead"
            placeholder="Cari nama, perusahaan, kebutuhan"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <nav className="flex rounded-lg border border-input bg-card p-0.5" aria-label="Tampilan">
          {views.map((v) => (
            <Link
              key={v.value}
              to="/leads"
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
        {tahap ? (
          <Link to="/leads" search={{ view }} className="text-sm text-accent-foreground">
            Hapus filter {leadStageMeta[tahap].label}
          </Link>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead className="hidden sm:table-header-group">
              <tr>
                <th scope="col" className={th}>
                  Lead
                </th>
                <th scope="col" className={th}>
                  Kebutuhan
                </th>
                <th scope="col" className={th}>
                  Status
                </th>
                <th scope="col" className={th}>
                  Follow-up
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Nilai
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-muted-foreground">
                    {data.rows.length === 0
                      ? view === 'open'
                        ? 'Belum ada lead aktif. Catat setiap orang yang tanya harga lewat WA atau telepon, supaya tidak ada yang lupa di-follow-up.'
                        : 'Belum ada lead di sini.'
                      : 'Tidak ada lead yang cocok.'}
                  </td>
                </tr>
              ) : (
                rows.map((lead) => <LeadTableRow key={lead.id} lead={lead} today={today} />)
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function LeadTableRow({ lead, today }: { lead: LeadRow; today: string }) {
  const meta = leadStageMeta[lead.stage]
  const due =
    lead.stage === 'won' || lead.stage === 'lost' ? null : followUpDue(lead.followUpOn, today)
  const value = lead.quote?.total ?? lead.estimatedValue
  return (
    <tr className="relative hover:bg-subtle max-sm:grid max-sm:gap-1 max-sm:border-b max-sm:border-divider max-sm:px-5 max-sm:py-3 max-sm:[&>td]:border-0 max-sm:[&>td]:p-0">
      <td className={td}>
        <Link
          to="/leads/$id"
          params={{ id: lead.id }}
          className="font-medium text-foreground no-underline after:absolute after:inset-0 hover:underline"
        >
          {leadTitle(lead)}
        </Link>
        <div className="text-[13px] text-faint">
          {lead.company ? `${lead.name} · ` : ''}
          {leadSourceLabel[lead.source]}
          {lead.assigneeName ? ` · ${lead.assigneeName}` : ''}
        </div>
      </td>
      <td className={cn(td, 'max-w-72')}>
        <div className="truncate">{lead.jobType ?? '—'}</div>
        {lead.location ? (
          <div className="truncate text-[13px] text-faint">{lead.location}</div>
        ) : null}
      </td>
      <td className={td}>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {lead.quote ? (
          <div className="mt-1 text-[13px] text-faint tabular-nums">{lead.quote.number}</div>
        ) : null}
      </td>
      <td className={cn(td, 'whitespace-nowrap')}>
        {due === null ? (
          <span className="text-faint">{lead.followUpOn ? formatDate(lead.followUpOn) : '—'}</span>
        ) : (
          <span
            className={cn(due > 0 && 'font-medium text-err', due === 0 && 'font-medium text-warn')}
          >
            {due > 0
              ? `Lewat ${due} hari`
              : due === 0
                ? 'Hari ini'
                : formatDate(lead.followUpOn ?? '')}
          </span>
        )}
      </td>
      <td className={cn(td, 'text-right tabular-nums whitespace-nowrap max-sm:text-left')}>
        {value ? formatRupiah(value) : <span className="text-faint">—</span>}
      </td>
    </tr>
  )
}
