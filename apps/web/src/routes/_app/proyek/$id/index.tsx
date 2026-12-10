import { projectCostTypeLabel } from '@fabrikasi/core/cashbook'
import {
  formatDecimalInput,
  formatQty,
  formatRupiah,
  isNegative,
  sumDecimals,
} from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { type ProjectStatus, projectCostTypes } from '@fabrikasi/core/schemas'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Ban,
  Check,
  FileCheck,
  FileText,
  HardHat,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  ReceiptText,
  RotateCcw,
  Truck,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { ProgressBar, UpdateFeed } from '@/components/field-updates'
import { fileUrl } from '@/components/file-upload'
import { PageHeader } from '@/components/page-header'
import { TotalsTable } from '@/components/quote-editor'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { projectAssetsQuery } from '@/lib/assets'
import { projectCashQuery } from '@/lib/cash'
import { projectBudgetQuery } from '@/lib/estimates'
import { projectUpdatesQuery } from '@/lib/field'
import { bastStatusMeta, deliveryStatusMeta, projectHandoversQuery } from '@/lib/handovers'
import { invoiceStatusMeta, projectBillingQuery } from '@/lib/invoices'
import { useCan, useFeature } from '@/lib/me'
import { daysLate, projectQuery, projectStages, projectStatusMeta } from '@/lib/projects'
import {
  formatDate,
  formatRelative,
  formatTimestamp,
  quoteStatusMeta,
  taxModeLabel,
} from '@/lib/quotes'
import { projectStockQuery } from '@/lib/stock'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/proyek/$id/')({
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(projectQuery(params.id)),
  component: ProjectDetailPage,
})

function ProjectDetailPage() {
  const { id } = Route.useParams()
  const { data: project } = useSuspenseQuery(projectQuery(id))
  const queryClient = useQueryClient()
  const today = todayIn()
  const meta = projectStatusMeta[project.status]
  const late = daysLate(project, today)
  const can = useCan()
  const handovers = useFeature('handovers')
  const canEdit = can('projects.edit')
  const canProgress = can('projects.progress')

  const move = useMutation({
    mutationFn: async (json: { status: ProjectStatus; note?: string | null }) =>
      (await ok(client.api.projects[':id'].status.$post({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(projectQuery(id).queryKey, updated)
      await queryClient.invalidateQueries({ queryKey: ['projects', 'list'] })
    },
  })

  const stageIndex = projectStages.indexOf(project.status as (typeof projectStages)[number])
  const next = stageIndex >= 0 ? projectStages[stageIndex + 1] : undefined
  const cancelled = project.status === 'cancelled'

  function goTo(status: ProjectStatus) {
    if (status === project.status || move.isPending) return
    const label = projectStatusMeta[status].label
    if (!window.confirm(`Pindahkan proyek ke tahap ${label}?`)) return
    move.mutate({ status })
  }

  function cancel() {
    const reason = window.prompt('Batalkan proyek ini? Tulis alasannya (opsional).', '')
    if (reason === null) return
    move.mutate({ status: 'cancelled', note: reason })
  }

  function reopen() {
    const before =
      project.activities.find((a) => a.toStatus === 'cancelled')?.fromStatus ?? 'preparation'
    if (!window.confirm(`Aktifkan lagi proyek ini di tahap ${projectStatusMeta[before].label}?`))
      return
    move.mutate({ status: before })
  }

  const actions: ReactNode[] = []
  if (canEdit && !cancelled && project.status !== 'closed') {
    actions.push(
      <Button key="cancel" variant="ghost" disabled={move.isPending} onClick={cancel}>
        <Ban aria-hidden="true" />
        Batalkan
      </Button>,
    )
  }
  if (can('cash.record') && !cancelled) {
    actions.push(
      <Link
        key="cost"
        to="/kas/baru"
        search={{ proyek: id }}
        className={buttonVariants({ variant: canEdit || canProgress ? 'ghost' : 'primary' })}
      >
        <Receipt aria-hidden="true" />
        Catat biaya
      </Link>,
    )
  }
  if (canEdit) {
    actions.push(
      <Link key="edit" to="/proyek/$id/edit" params={{ id }} className={buttonVariants()}>
        <Pencil aria-hidden="true" />
        Ubah
      </Link>,
    )
  }
  if (cancelled && canEdit) {
    actions.push(
      <Button key="reopen" variant="primary" disabled={move.isPending} onClick={reopen}>
        <RotateCcw aria-hidden="true" />
        Aktifkan lagi
      </Button>,
    )
  } else if (next && !cancelled && canProgress) {
    actions.push(
      <Button key="next" variant="primary" disabled={move.isPending} onClick={() => goTo(next)}>
        Lanjut ke {projectStatusMeta[next].label}
        <ArrowRight aria-hidden="true" />
      </Button>,
    )
  }

  const { customer } = project

  return (
    <>
      <Breadcrumb items={[{ label: 'Proyek', to: '/proyek' }, { label: project.number }]} />
      <PageHeader
        title={project.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <span className="tabular-nums">{project.number}</span>
            <span>{customer.name}</span>
          </span>
        }
        actions={actions}
      />

      {move.error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {move.error.message}
        </p>
      ) : null}

      {cancelled ? (
        <p className="mb-5 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          Proyek ini dibatalkan {formatTimestamp(project.statusChangedAt)}.
          {project.activities[0]?.toStatus === 'cancelled' && project.activities[0].note
            ? ` Alasan: ${project.activities[0].note}`
            : ''}
        </p>
      ) : (
        <StageTrack
          current={project.status}
          pending={move.isPending}
          onSelect={canProgress ? goTo : undefined}
        />
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          <ProjectProgress
            projectId={id}
            canReport={canProgress && !cancelled}
            canManage={canEdit}
          />

          {project.valueHidden ? null : (
            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle>Nilai kontrak</CardTitle>
                <span className="text-[13px] text-muted-foreground">
                  {taxModeLabel[project.taxMode]}
                </span>
              </CardHeader>
              <div className="px-5 py-4">
                <TotalsTable
                  totals={{ ...project, subtotal: project.contractValue }}
                  taxMode={project.taxMode}
                  taxRate={project.taxRate}
                  subtotalLabel="Nilai kontrak"
                />
              </div>
              {can('invoices.view') ? (
                <ProjectBilling
                  projectId={id}
                  terms={project.terms}
                  canBill={can('invoices.edit') && !cancelled}
                  canMakeBast={can('documents.edit') && !cancelled && handovers}
                />
              ) : (
                <TermsTable terms={project.terms} />
              )}
            </Card>
          )}

          {!project.valueHidden && can('cash.view') ? (
            <ProjectCosts
              projectId={id}
              contractValue={project.contractValue}
              showBudget={can('costing.view')}
            />
          ) : null}

          <ProjectHandovers
            projectId={id}
            canEdit={can('documents.edit') && !cancelled && handovers}
          />

          {can('stock.view') ? <ProjectStock projectId={id} /> : null}
          {can('assets.view') ? <ProjectAssets projectId={id} /> : null}

          {!project.valueHidden && project.quote ? (
            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle>Penawaran</CardTitle>
              </CardHeader>
              <ul className="divide-y divide-divider">
                <li>
                  <Link
                    to="/penawaran/$id"
                    params={{ id: project.quote.id }}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-subtle"
                  >
                    <FileText className="size-4 text-faint" aria-hidden="true" />
                    <span className="min-w-0 flex-1 basis-48">
                      <span className="block text-sm font-medium tabular-nums">
                        Penawaran {project.quote.number}
                      </span>
                      <span className="block truncate text-xs text-faint">
                        {project.quote.subject} · {formatDate(project.quote.issueDate)}
                      </span>
                    </span>
                    <QuoteBadge quote={project.quote} today={today} />
                    <span className="text-sm tabular-nums">
                      {formatRupiah(project.quote.total)}
                    </span>
                  </Link>
                </li>
              </ul>
            </Card>
          ) : null}
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Detail</CardTitle>
            </CardHeader>
            <dl className="grid gap-3 px-5 py-4 text-sm">
              <Field label="Pelanggan">
                <div className="font-medium text-foreground">{customer.name}</div>
                {customer.address ? (
                  <div className="whitespace-pre-line">{customer.address}</div>
                ) : null}
                {customer.phone ? <div>{customer.phone}</div> : null}
              </Field>
              {project.location ? (
                <Field label="Lokasi pekerjaan">
                  <div className="whitespace-pre-line">{project.location}</div>
                </Field>
              ) : null}
              {project.poNumber || project.poDate || project.poFile ? (
                <Field label="PO / SPK">
                  {project.poNumber ?? '—'}
                  {project.poDate ? ` · ${formatDate(project.poDate)}` : ''}
                  {project.poFile ? (
                    <a
                      href={fileUrl(project.poFile.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 flex items-center gap-1 font-medium text-accent-foreground hover:underline"
                    >
                      <Paperclip className="size-3.5 flex-none" aria-hidden="true" />
                      <span className="truncate">{project.poFile.name}</span>
                    </a>
                  ) : null}
                </Field>
              ) : null}
              <Field label="Mulai">{project.startDate ? formatDate(project.startDate) : '—'}</Field>
              <Field label="Target selesai">
                {project.targetDate ? (
                  <span className={cn(late > 0 && 'font-medium text-err')}>
                    {formatDate(project.targetDate)}
                    {late > 0 ? ` · lewat ${late} hari` : ''}
                  </span>
                ) : (
                  '—'
                )}
              </Field>
            </dl>
          </Card>

          {project.notes ? (
            <Card>
              <CardHeader>
                <CardTitle>Catatan internal</CardTitle>
              </CardHeader>
              <p className="px-5 py-4 text-sm whitespace-pre-line text-muted-foreground">
                {project.notes}
              </p>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Riwayat</CardTitle>
            </CardHeader>
            <ol className="grid gap-4 px-5 py-4">
              {project.activities.map((a) => (
                <li key={a.id} className="relative pl-5 text-[13px]">
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 left-0 size-2 rounded-full bg-primary/60"
                  />
                  <div className="font-medium text-foreground">
                    {a.kind === 'created'
                      ? 'Proyek dibuat'
                      : `${a.toStatus ? projectStatusMeta[a.toStatus].label : ''}`}
                    {a.kind === 'status' && a.fromStatus ? (
                      <span className="font-normal text-faint">
                        {' '}
                        dari {projectStatusMeta[a.fromStatus].label}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-faint">
                    {a.actorName} ·{' '}
                    <time dateTime={a.createdAt} title={formatTimestamp(a.createdAt)}>
                      {formatRelative(a.createdAt)}
                    </time>
                  </div>
                  {a.note ? (
                    <p className="mt-1 whitespace-pre-line text-muted-foreground">{a.note}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </Card>
        </aside>
      </div>
    </>
  )
}

/** The six working stages; each one can be picked to move the project there. */
function StageTrack({
  current,
  pending,
  onSelect,
}: {
  current: ProjectStatus
  pending: boolean
  /** Left out for members who can't move the project. */
  onSelect?: (status: ProjectStatus) => void
}) {
  const index = projectStages.indexOf(current as (typeof projectStages)[number])
  return (
    <Card className="mb-5 px-3 py-3 sm:px-4">
      <p className="mb-2 px-1 text-[13px] text-muted-foreground sm:hidden">
        Tahap {index + 1} dari {projectStages.length}:{' '}
        <span className="font-medium text-foreground">{projectStatusMeta[current].label}</span>
      </p>
      <ol className="grid grid-cols-6 gap-1.5">
        {projectStages.map((stage, i) => {
          const done = i < index
          const active = i === index
          return (
            <li key={stage}>
              <button
                type="button"
                disabled={pending || active || !onSelect}
                aria-current={active ? 'step' : undefined}
                title={
                  active || !onSelect ? undefined : `Pindah ke ${projectStatusMeta[stage].label}`
                }
                onClick={() => onSelect?.(stage)}
                className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-md px-1 py-1 text-left disabled:cursor-default enabled:hover:bg-hover"
              >
                <span
                  className={cn(
                    'h-1.5 w-full rounded-full',
                    done || active ? 'bg-primary' : 'bg-divider',
                    active && 'ring-2 ring-primary/25',
                  )}
                />
                <span
                  className={cn(
                    'hidden items-center gap-1 truncate text-xs sm:flex',
                    active ? 'font-semibold text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {done ? (
                    <Check className="size-3 shrink-0 text-primary" aria-hidden="true" />
                  ) : null}
                  {projectStatusMeta[stage].label}
                </span>
                <span className="sr-only sm:hidden">{projectStatusMeta[stage].label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

/** Termin with the invoice that bills each, retention held back, and other invoices. */
function ProjectBilling({
  projectId,
  terms,
  canBill,
  canMakeBast,
}: {
  projectId: string
  terms: { id: string; label: string; percent: string; note: string | null; amount: string }[]
  canBill: boolean
  canMakeBast: boolean
}) {
  const { data: billing } = useQuery(projectBillingQuery(projectId))
  if (!billing) return <TermsTable terms={terms} />
  const other = billing.invoices.filter((inv) => !inv.termId && inv.status !== 'cancelled')
  const retentionLeft = Number(billing.retention.outstanding) > 0
  return (
    <div className="border-t border-divider">
      <h3 className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-2 text-[13px] font-semibold">
        Termin &amp; penagihan
        {billing.invoices.length > 0 ? (
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            Ditagih {formatRupiah(billing.billed)} · dibayar {formatRupiah(billing.paid)}
          </span>
        ) : null}
      </h3>
      {terms.length === 0 ? (
        <p className="px-5 pb-4 text-[13px] text-muted-foreground">
          Belum ada jadwal termin. Atur lewat tombol Ubah.
        </p>
      ) : (
        <ol className="divide-y divide-divider">
          {terms.map((t, i) => {
            const billed = billing.terms.find((b) => b.id === t.id)
            const invoice = billed?.invoice ?? null
            const needsBast = Boolean(billed?.requiresBast)
            const waitingBast = needsBast && billing.signedBasts.length === 0
            const meta = invoice
              ? invoiceStatusMeta(invoice.displayStatus, invoice.daysOverdue)
              : null
            return (
              <li
                key={t.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2.5 text-sm"
              >
                <span className="w-5 text-faint tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{t.label}</span>{' '}
                  <span className="text-muted-foreground tabular-nums">
                    {formatDecimalInput(t.percent)}%
                  </span>
                  {needsBast ? (
                    <Badge tone={waitingBast && !invoice ? 'warn' : 'neutral'} className="ml-2">
                      Perlu BAST
                    </Badge>
                  ) : null}
                  {t.note ? (
                    <span className="block truncate text-xs text-faint">{t.note}</span>
                  ) : null}
                </span>
                <span className="font-medium whitespace-nowrap tabular-nums">
                  {formatRupiah(t.amount)}
                </span>
                <span className="flex w-full justify-end sm:w-56">
                  {invoice && meta ? (
                    <Link
                      to="/invoice/$id"
                      params={{ id: invoice.id }}
                      className="inline-flex items-center gap-2 text-[13px] font-medium text-accent-foreground hover:underline"
                    >
                      <span className="tabular-nums">{invoice.number}</span>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </Link>
                  ) : waitingBast ? (
                    canMakeBast ? (
                      <Link
                        to="/bast/baru"
                        search={{ proyek: projectId }}
                        className={buttonVariants({ size: 'sm' })}
                      >
                        <FileCheck aria-hidden="true" />
                        Buat BAST dulu
                      </Link>
                    ) : (
                      <span className="text-[13px] text-faint">Menunggu BAST</span>
                    )
                  ) : canBill ? (
                    <Link
                      to="/invoice/baru"
                      search={{ termin: t.id }}
                      className={buttonVariants({ size: 'sm' })}
                    >
                      <ReceiptText aria-hidden="true" />
                      Buat invoice
                    </Link>
                  ) : (
                    <span className="text-[13px] text-faint">Belum ditagih</span>
                  )}
                </span>
              </li>
            )
          })}
        </ol>
      )}

      {Number(billing.retentionPercent) > 0 || Number(billing.retention.held) > 0 ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-divider bg-subtle/60 px-5 py-3 text-[13px]">
          <span className="min-w-0 flex-1 text-muted-foreground">
            Retensi {formatDecimalInput(billing.retentionPercent)}% ditahan{' '}
            <span className="font-medium text-foreground tabular-nums">
              {formatRupiah(billing.retention.held)}
            </span>
            {Number(billing.retention.billed) > 0
              ? ` · sudah ditagih ${formatRupiah(billing.retention.billed)}`
              : ''}
          </span>
          {canBill && retentionLeft ? (
            <Link
              to="/invoice/baru"
              search={{ retensi: projectId }}
              className={buttonVariants({ size: 'sm' })}
            >
              Tagih retensi {formatRupiah(billing.retention.outstanding)}
            </Link>
          ) : null}
        </div>
      ) : null}

      {other.length > 0 ? (
        <ul className="divide-y divide-divider border-t border-divider">
          {other.map((inv) => {
            const meta = invoiceStatusMeta(inv.displayStatus, inv.daysOverdue)
            return (
              <li key={inv.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <Link
                  to="/invoice/$id"
                  params={{ id: inv.id }}
                  className="min-w-0 flex-1 truncate font-medium text-accent-foreground hover:underline"
                >
                  {inv.number}{' '}
                  <span className="font-normal text-muted-foreground">· {inv.subject}</span>
                </Link>
                <span className="tabular-nums">{formatRupiah(inv.amountDue)}</span>
                <Badge tone={meta.tone}>{meta.label}</Badge>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

function TermsTable({
  terms,
}: {
  terms: { id: string; label: string; percent: string; note: string | null; amount: string }[]
}) {
  if (terms.length === 0) {
    return (
      <p className="border-t border-divider px-5 py-4 text-[13px] text-muted-foreground">
        Belum ada jadwal termin. Atur lewat tombol Ubah.
      </p>
    )
  }
  return (
    <div className="border-t border-divider">
      <h3 className="px-5 pt-4 pb-2 text-[13px] font-semibold">Termin pembayaran</h3>
      <ol className="divide-y divide-divider">
        {terms.map((t, i) => (
          <li key={t.id} className="flex items-baseline gap-3 px-5 py-2.5 text-sm">
            <span className="w-5 text-faint tabular-nums">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="font-medium">{t.label}</span>{' '}
              <span className="text-muted-foreground tabular-nums">
                {formatDecimalInput(t.percent)}%
              </span>
              {t.note ? <span className="block truncate text-xs text-faint">{t.note}</span> : null}
            </span>
            <span className="font-medium whitespace-nowrap tabular-nums">
              {formatRupiah(t.amount)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function QuoteBadge({
  quote,
  today,
}: {
  quote: { status: Parameters<typeof quoteStatusMeta>[0]; validUntil: string }
  today: string
}) {
  const meta = quoteStatusMeta(quote.status, quote.validUntil, today)
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="mt-0.5 text-muted-foreground">{children}</dd>
    </div>
  )
}

/**
 * What the project has cost so far, from the cash book. With an estimate behind
 * its quote, each cost type is set against its budget and the margin is projected.
 */
function ProjectCosts({
  projectId,
  contractValue,
  showBudget,
}: {
  projectId: string
  contractValue: string
  showBudget: boolean
}) {
  const { data } = useQuery(projectCashQuery(projectId))
  const { data: plan } = useQuery({ ...projectBudgetQuery(projectId), enabled: showBudget })
  if (!data) return null
  const budget = plan?.budget ?? null
  const margin = sumDecimals([contractValue, `-${data.totalCost}`])
  const header = (
    <CardHeader>
      <CardTitle>{budget ? 'Budget vs aktual' : 'Biaya proyek'}</CardTitle>
      <span className="flex flex-wrap gap-x-3 text-[13px]">
        {budget ? (
          <Link
            to="/estimasi/$id"
            params={{ id: budget.estimate.id }}
            search={{ versi: budget.estimate.version }}
            className="font-medium text-accent-foreground hover:underline"
          >
            {budget.estimate.number} v{budget.estimate.version}
          </Link>
        ) : null}
        <Link
          to="/kas"
          search={{ proyek: projectId }}
          className="font-medium text-accent-foreground hover:underline"
        >
          {data.transactions} transaksi
        </Link>
      </span>
    </CardHeader>
  )

  if (!budget) {
    return (
      <Card className="overflow-hidden">
        {header}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4 text-sm sm:grid-cols-4">
          {projectCostTypes.map((type) => (
            <div key={type}>
              <dt className="text-xs text-muted-foreground">{projectCostTypeLabel[type]}</dt>
              <dd className="font-medium tabular-nums">{formatRupiah(data.costs[type])}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-divider bg-subtle/60 px-5 py-3 text-sm">
          <span>
            Total biaya{' '}
            <span className="font-semibold tabular-nums">{formatRupiah(data.totalCost)}</span>
            {Number(data.fromStock) > 0 ? (
              <span className="text-muted-foreground">
                {' '}
                (termasuk material gudang {formatRupiah(data.fromStock)})
              </span>
            ) : null}
          </span>
          <span className="text-muted-foreground">
            Sisa dari nilai kontrak{' '}
            <span
              className={cn(
                'font-semibold tabular-nums',
                isNegative(margin) ? 'text-err' : 'text-ok',
              )}
            >
              {formatRupiah(margin)}
            </span>
          </span>
        </div>
      </Card>
    )
  }

  // A cost type that ran over its budget is expected to end at what it has cost so far.
  const expected = sumDecimals([
    budget.overhead,
    ...projectCostTypes.map((type) =>
      Number(data.costs[type]) > Number(budget.budget[type])
        ? data.costs[type]
        : budget.budget[type],
    ),
  ])
  const planned = sumDecimals([contractValue, `-${budget.hpp}`])
  const projected = sumDecimals([contractValue, `-${expected}`])
  const share = (value: string) =>
    Number(contractValue) > 0
      ? ` (${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format((Number(value) / Number(contractValue)) * 100)}%)`
      : ''
  const cell = 'px-4 py-2.5 text-right tabular-nums first:pl-5 first:text-left last:pr-5'
  return (
    <Card className="overflow-hidden">
      {header}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-divider text-xs text-muted-foreground">
              <th scope="col" className={cn(cell, 'font-medium')}>
                Jenis biaya
              </th>
              <th scope="col" className={cn(cell, 'font-medium')}>
                Budget
              </th>
              <th scope="col" className={cn(cell, 'font-medium')}>
                Aktual
              </th>
              <th scope="col" className={cn(cell, 'font-medium')}>
                Sisa budget
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {projectCostTypes.map((type) => {
              const left = sumDecimals([budget.budget[type], `-${data.costs[type]}`])
              const used =
                Number(budget.budget[type]) > 0
                  ? Math.min(100, (Number(data.costs[type]) / Number(budget.budget[type])) * 100)
                  : Number(data.costs[type]) > 0
                    ? 100
                    : 0
              return (
                <tr key={type}>
                  <th scope="row" className={cn(cell, 'font-normal')}>
                    {projectCostTypeLabel[type]}
                    <span className="mt-1 block h-1 w-24 overflow-hidden rounded-full bg-subtle">
                      <span
                        className={cn(
                          'block h-full rounded-full',
                          isNegative(left) ? 'bg-err' : 'bg-primary',
                        )}
                        style={{ width: `${used}%` }}
                      />
                    </span>
                  </th>
                  <td className={cell}>{formatRupiah(budget.budget[type])}</td>
                  <td className={cell}>{formatRupiah(data.costs[type])}</td>
                  <td className={cn(cell, isNegative(left) ? 'text-err' : '')}>
                    {formatRupiah(left)}
                  </td>
                </tr>
              )
            })}
            <tr className="text-muted-foreground">
              <th scope="row" className={cn(cell, 'font-normal')}>
                Overhead
              </th>
              <td className={cell}>{formatRupiah(budget.overhead)}</td>
              <td className={cell}>—</td>
              <td className={cell}>—</td>
            </tr>
            <tr className="font-semibold">
              <th scope="row" className={cell}>
                Total
              </th>
              <td className={cell}>{formatRupiah(budget.hpp)}</td>
              <td className={cell}>{formatRupiah(data.totalCost)}</td>
              <td
                className={cn(
                  cell,
                  isNegative(sumDecimals([budget.hpp, `-${data.totalCost}`])) ? 'text-err' : '',
                )}
              >
                {formatRupiah(sumDecimals([budget.hpp, `-${data.totalCost}`]))}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-divider bg-subtle/60 px-5 py-3 text-sm">
        <span className="text-muted-foreground">
          Margin rencana{' '}
          <span className="font-semibold text-foreground tabular-nums">
            {formatRupiah(planned)}
            {share(planned)}
          </span>
        </span>
        <span className="text-muted-foreground">
          Proyeksi margin{' '}
          <span
            className={cn(
              'font-semibold tabular-nums',
              isNegative(projected) ? 'text-err' : 'text-ok',
            )}
          >
            {formatRupiah(projected)}
            {share(projected)}
          </span>
        </span>
      </div>
    </Card>
  )
}

/** Surat jalan and BAST of the project, with how much of each quote line has gone out. */
function ProjectHandovers({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const { data } = useQuery(projectHandoversQuery(projectId))
  if (!data) return null
  const deliveries = data.deliveries.filter((d) => d.status !== 'cancelled')
  const basts = data.basts.filter((b) => b.status !== 'cancelled')
  const empty = deliveries.length === 0 && basts.length === 0
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Pengiriman &amp; serah terima</CardTitle>
        {canEdit ? (
          <span className="flex gap-2">
            <Link
              to="/surat-jalan/baru"
              search={{ proyek: projectId }}
              className={buttonVariants({ size: 'sm' })}
            >
              <Plus aria-hidden="true" />
              Surat jalan
            </Link>
            <Link
              to="/bast/baru"
              search={{ proyek: projectId }}
              className={buttonVariants({ size: 'sm' })}
            >
              <Plus aria-hidden="true" />
              BAST
            </Link>
          </span>
        ) : null}
      </CardHeader>

      {data.progress.length > 0 && deliveries.length > 0 ? (
        <ul className="grid gap-3 border-b border-divider px-5 py-4">
          {data.progress.map((line) => {
            const ordered = Number(line.ordered)
            const done = Number(line.delivered)
            const onTheWay = Number(line.onTheWay)
            const pct = (v: number) => (ordered > 0 ? Math.min(100, (v / ordered) * 100) : 0)
            return (
              <li key={line.quoteItemId} className="grid gap-1.5 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="min-w-0 truncate">{line.description}</span>
                  <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                    {formatQty(done + onTheWay)} / {formatQty(line.ordered)} {line.unit} terkirim
                  </span>
                </div>
                <div
                  className="flex h-1.5 overflow-hidden rounded-full bg-subtle"
                  role="img"
                  aria-label={`${formatQty(done)} diterima, ${formatQty(onTheWay)} dalam perjalanan dari ${formatQty(line.ordered)} ${line.unit}`}
                >
                  <span className="bg-ok" style={{ width: `${pct(done)}%` }} />
                  <span className="bg-info" style={{ width: `${pct(onTheWay)}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}

      {empty ? (
        <p className="px-5 py-4 text-[13px] text-muted-foreground">
          Belum ada surat jalan atau BAST.
          {canEdit
            ? ' Buat surat jalan saat barang dikirim, dan BAST saat pekerjaan diserahkan.'
            : ''}
        </p>
      ) : (
        <ul className="divide-y divide-divider">
          {deliveries.map((d) => {
            const meta = deliveryStatusMeta(d.status)
            return (
              <li key={d.id}>
                <Link
                  to="/surat-jalan/$id"
                  params={{ id: d.id }}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 hover:bg-subtle"
                >
                  <Truck className="size-4 text-faint" aria-hidden="true" />
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block text-sm font-medium tabular-nums">
                      Surat jalan {d.number}
                    </span>
                    <span className="block truncate text-xs text-faint">
                      {formatDate(d.date)} · {d.itemCount} barang
                      {d.receivedBy ? ` · diterima ${d.receivedBy}` : ''}
                    </span>
                  </span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                </Link>
              </li>
            )
          })}
          {basts.map((b) => {
            const meta = bastStatusMeta(b.status)
            return (
              <li key={b.id}>
                <Link
                  to="/bast/$id"
                  params={{ id: b.id }}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 hover:bg-subtle"
                >
                  <FileCheck className="size-4 text-faint" aria-hidden="true" />
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block text-sm font-medium tabular-nums">BAST {b.number}</span>
                    <span className="block truncate text-xs text-faint">
                      {formatDate(b.date)} · progres {b.progress}%
                    </span>
                  </span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/** Material the project took from the warehouse, less what came back, and leftover pieces used on it. */
function ProjectStock({ projectId }: { projectId: string }) {
  const { data } = useQuery(projectStockQuery(projectId))
  if (!data || (data.rows.length === 0 && data.offcuts.length === 0)) return null
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Material dari gudang</CardTitle>
        {data.total ? (
          <span className="text-[13px] font-medium tabular-nums">{formatRupiah(data.total)}</span>
        ) : null}
      </CardHeader>
      <ul className="divide-y divide-divider text-sm">
        {data.rows.map((r) => (
          <li key={r.stockItemId} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
            <Link
              to="/stok/$id"
              params={{ id: r.stockItemId }}
              className="min-w-0 truncate text-foreground no-underline hover:underline"
            >
              {r.name}
            </Link>
            <span className="whitespace-nowrap tabular-nums">
              {formatQty(r.qty)} {r.unit}
              {r.value ? <span className="text-faint"> · {formatRupiah(r.value)}</span> : null}
            </span>
          </li>
        ))}
        {data.offcuts.map((o) => (
          <li key={o.id} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
            <span className="min-w-0 truncate">
              {o.description} <span className="text-faint">(sisa potongan)</span>
            </span>
            <span className="whitespace-nowrap tabular-nums">
              {o.size} × {o.qty}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Equipment out at the project now: mesin las, genset, scaffolding. */
function ProjectAssets({ projectId }: { projectId: string }) {
  const { data } = useQuery(projectAssetsQuery(projectId))
  if (!data || data.length === 0) return null
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Alat di proyek ini</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-divider text-sm">
        {data.map((a) => (
          <li key={a.id} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
            <Link
              to="/aset/$id"
              params={{ id: a.id }}
              className="min-w-0 truncate text-foreground no-underline hover:underline"
            >
              {a.code ? <span className="text-faint">{a.code} · </span> : null}
              {a.name}
            </Link>
            {a.since ? (
              <span className="whitespace-nowrap text-[13px] text-faint">
                sejak {formatDate(a.since)}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Latest field reports: percent done, what was worked on, problems and photos. */
function ProjectProgress({
  projectId,
  canReport,
  canManage,
}: {
  projectId: string
  canReport: boolean
  canManage: boolean
}) {
  const { data: updates } = useQuery(projectUpdatesQuery(projectId))
  if (!updates || (updates.length === 0 && !canReport)) return null
  const percent = updates.find((u) => u.percent !== null)?.percent ?? null
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Progress lapangan</CardTitle>
        <Link
          to="/lapangan/$id"
          params={{ id: projectId }}
          className={buttonVariants({ size: 'sm', variant: canReport ? 'default' : 'ghost' })}
        >
          {canReport ? <HardHat aria-hidden="true" /> : null}
          {canReport ? 'Lapor progress' : 'Semua laporan'}
        </Link>
      </CardHeader>
      {updates.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">
          Belum ada laporan. Mandor bisa lapor progress, kendala, dan foto dari HP lewat menu
          Lapangan.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-3 border-b border-divider px-5 py-4">
            <ProgressBar percent={percent} className="flex-1" />
            <span className="text-lg font-semibold tabular-nums">
              {percent === null ? '—' : `${percent}%`}
            </span>
          </div>
          <UpdateFeed
            projectId={projectId}
            updates={updates}
            canReport={canReport}
            canManage={canManage}
            limit={3}
          />
          {updates.length > 3 ? (
            <Link
              to="/lapangan/$id"
              params={{ id: projectId }}
              className="block border-t border-divider px-5 py-3 text-sm font-medium text-accent-foreground no-underline hover:bg-subtle"
            >
              Lihat {updates.length - 3} laporan lainnya
            </Link>
          ) : null}
        </>
      )}
    </Card>
  )
}
