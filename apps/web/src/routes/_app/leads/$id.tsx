import { formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type { LeadData, LeadInput, LeadStage } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowRight, Ban, FileText, Paperclip, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { FileAttachment, fileUrl } from '@/components/file-upload'
import { LeadForm } from '@/components/lead-form'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import {
  followUpDue,
  type Lead,
  leadPipeline,
  leadQuery,
  leadSourceLabel,
  leadStageMeta,
  leadTitle,
} from '@/lib/leads'
import { requireCan, useCan } from '@/lib/me'
import { formatDate, formatRelative, formatTimestamp } from '@/lib/quotes'
import { cn, whatsappNumber, whatsappUrl } from '@/lib/utils'

export const Route = createFileRoute('/_app/leads/$id')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'leads.view'),
  loader: ({ context, params }) => context.queryClient.ensureQueryData(leadQuery(params.id)),
  component: LeadDetailPage,
})

function LeadDetailPage() {
  const { id } = Route.useParams()
  const { data: lead } = useSuspenseQuery(leadQuery(id))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const can = useCan()
  const canEdit = can('leads.edit')
  const [editing, setEditing] = useState(false)
  const today = todayIn()
  const meta = leadStageMeta[lead.stage]
  const closed = lead.stage === 'won' || lead.stage === 'lost'

  const saved = async (updated: Lead) => {
    queryClient.setQueryData(leadQuery(id).queryKey, updated)
    await queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })
  }

  const update = useMutation({
    mutationFn: async (json: LeadData) =>
      (await ok(client.api.leads[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (updated) => {
      await saved(updated)
      setEditing(false)
    },
  })
  const move = useMutation({
    mutationFn: async (json: { stage: LeadStage; note?: string | null }) =>
      (await ok(client.api.leads[':id'].stage.$post({ param: { id }, json }))).json(),
    onSuccess: saved,
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.leads[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: leadQuery(id).queryKey })
      await queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })
      await navigate({ to: '/leads' })
    },
  })
  const startQuote = useMutation({
    mutationFn: async () =>
      lead.customerId
        ? lead
        : (await ok(client.api.leads[':id'].customer.$post({ param: { id } }))).json(),
    onSuccess: async (updated) => {
      await saved(updated)
      await queryClient.invalidateQueries({ queryKey: ['customers'] })
      await navigate({ to: '/penawaran/baru', search: { lead: id } })
    },
  })

  function goTo(stage: LeadStage) {
    if (stage === lead.stage || move.isPending) return
    if (stage === 'quoted' && !lead.quote) {
      startQuote.mutate()
      return
    }
    if (!window.confirm(`Pindahkan lead ke tahap ${leadStageMeta[stage].label}?`)) return
    move.mutate({ stage })
  }
  function markLost() {
    const reason = window.prompt('Kenapa tidak jadi? (mis. harga, waktu, pilih vendor lain)', '')
    if (reason === null) return
    if (!reason.trim()) {
      window.alert('Alasan perlu diisi, supaya bisa dievaluasi nanti.')
      return
    }
    move.mutate({ stage: 'lost', note: reason })
  }

  const wa = whatsappNumber(lead.phone)
  const actions: ReactNode[] = []
  if (wa) {
    actions.push(
      <a
        key="wa"
        href={whatsappUrl(`Halo ${lead.name}, `, lead.phone)}
        target="_blank"
        rel="noreferrer"
        className={buttonVariants({ variant: 'ghost' })}
      >
        Chat WhatsApp
      </a>,
    )
  }
  if (canEdit && !editing) {
    actions.push(
      <Button key="edit" onClick={() => setEditing(true)}>
        <Pencil aria-hidden="true" />
        Ubah
      </Button>,
    )
  }
  // A cancelled quote can be replaced by a new one.
  const quoteCancelled = lead.quote?.status === 'cancelled'
  if (lead.quote) {
    actions.push(
      <Link
        key="quote"
        to="/penawaran/$id"
        params={{ id: lead.quote.id }}
        className={buttonVariants({ variant: quoteCancelled ? 'default' : 'primary' })}
      >
        Lihat penawaran
        <ArrowRight aria-hidden="true" />
      </Link>,
    )
  }
  if ((!lead.quote || quoteCancelled) && !closed && can('quotes.edit') && canEdit) {
    actions.push(
      <Button
        key="new-quote"
        variant="primary"
        disabled={startQuote.isPending}
        onClick={() => startQuote.mutate()}
      >
        <FileText aria-hidden="true" />
        Buat penawaran
      </Button>,
    )
  }

  const error = move.error ?? startQuote.error ?? remove.error
  const pipelineIndex = leadPipeline.indexOf(lead.stage as (typeof leadPipeline)[number])

  return (
    <>
      <Breadcrumb items={[{ label: 'Leads', to: '/leads' }, { label: leadTitle(lead) }]} />
      <PageHeader
        title={leadTitle(lead)}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <span>{leadSourceLabel[lead.source]}</span>
            <span>
              masuk{' '}
              <time dateTime={lead.createdAt} title={formatTimestamp(lead.createdAt)}>
                {formatRelative(lead.createdAt)}
              </time>
            </span>
          </span>
        }
        actions={actions}
      />

      {error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error.message}
        </p>
      ) : null}

      {lead.stage === 'lost' ? (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          <span className="mr-auto">
            Lead ini kalah {formatTimestamp(lead.stageChangedAt)}
            {lead.lostReason ? `. Alasan: ${lead.lostReason}` : ''}
          </span>
          {canEdit ? (
            <Button
              size="sm"
              disabled={move.isPending}
              onClick={() => move.mutate({ stage: lead.quote ? 'quoted' : 'contacted' })}
            >
              <RotateCcw aria-hidden="true" />
              Buka lagi
            </Button>
          ) : null}
        </div>
      ) : (
        <ol className="mb-5 grid grid-cols-5 gap-1.5" aria-label="Tahap lead">
          {leadPipeline.map((stage, i) => {
            const done = i <= pipelineIndex
            return (
              <li key={stage}>
                <button
                  type="button"
                  disabled={!canEdit || move.isPending || stage === lead.stage}
                  onClick={() => goTo(stage)}
                  aria-current={stage === lead.stage ? 'step' : undefined}
                  title={leadStageMeta[stage].hint}
                  className="group grid w-full gap-1.5 text-left disabled:cursor-default"
                >
                  <span
                    className={cn(
                      'h-1.5 rounded-full bg-divider',
                      done && 'bg-primary',
                      canEdit && !done && 'group-enabled:group-hover:bg-primary/40',
                    )}
                  />
                  <span
                    className={cn(
                      'truncate text-xs text-muted-foreground',
                      stage === lead.stage && 'font-semibold text-foreground',
                    )}
                  >
                    {leadStageMeta[stage].label}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}

      {editing ? (
        <Card className="mb-5">
          <CardHeader>
            <CardTitle>Ubah lead</CardTitle>
          </CardHeader>
          <LeadForm
            defaultValues={toInput(lead)}
            submitLabel="Simpan perubahan"
            pending={update.isPending}
            error={update.error?.message}
            onSubmit={(json) => update.mutate(json)}
            onCancel={() => setEditing(false)}
          />
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Kebutuhan</CardTitle>
            </CardHeader>
            <dl className="grid gap-4 px-5 py-4 text-sm sm:grid-cols-2">
              <Field label="Pekerjaan">{lead.jobType ?? '—'}</Field>
              <Field label="Ukuran / jumlah">{lead.quantity ?? '—'}</Field>
              <Field label="Lokasi">{lead.location ?? '—'}</Field>
              <Field label="Perkiraan nilai">
                {lead.estimatedValue ? formatRupiah(lead.estimatedValue) : '—'}
              </Field>
              {lead.description ? (
                <Field label="Catatan" className="sm:col-span-2">
                  <p className="whitespace-pre-line">{lead.description}</p>
                </Field>
              ) : null}
            </dl>
          </Card>

          <Attachments lead={lead} canEdit={canEdit} onSaved={saved} />

          {lead.quote ? (
            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle>Penawaran</CardTitle>
              </CardHeader>
              <Link
                to="/penawaran/$id"
                params={{ id: lead.quote.id }}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 no-underline hover:bg-subtle"
              >
                <FileText className="size-4 text-faint" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-sm font-medium tabular-nums text-foreground">
                  {lead.quote.number}
                </span>
                <span className="text-sm tabular-nums">{formatRupiah(lead.quote.total)}</span>
              </Link>
            </Card>
          ) : null}
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Kontak</CardTitle>
            </CardHeader>
            <dl className="grid gap-3 px-5 py-4 text-sm">
              <Field label="Nama">
                <div className="font-medium text-foreground">{lead.name}</div>
                {lead.company ? <div>{lead.company}</div> : null}
              </Field>
              <Field label="WhatsApp / telepon">
                {lead.phone ? (
                  wa ? (
                    <a
                      href={whatsappUrl(`Halo ${lead.name}, `, lead.phone)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-accent-foreground hover:underline"
                    >
                      {lead.phone}
                    </a>
                  ) : (
                    lead.phone
                  )
                ) : (
                  '—'
                )}
              </Field>
              {lead.email ? <Field label="Email">{lead.email}</Field> : null}
              <Field label="Penanggung jawab">{lead.assigneeName ?? '—'}</Field>
              <Field label="Follow-up berikutnya">
                <FollowUp lead={lead} today={today} />
              </Field>
              {lead.customer ? (
                <Field label="Pelanggan">
                  <Link to="/pelanggan" className="text-accent-foreground hover:underline">
                    {lead.customer.name}
                  </Link>
                </Field>
              ) : null}
            </dl>
          </Card>

          <Notes lead={lead} canEdit={canEdit} onSaved={saved} />

          {canEdit && !closed ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" disabled={move.isPending} onClick={markLost}>
                <Ban aria-hidden="true" />
                Tandai kalah
              </Button>
              {!lead.quote ? (
                <Button
                  variant="danger"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm('Hapus lead ini? Catatannya ikut terhapus.')) remove.mutate()
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  Hapus
                </Button>
              ) : null}
            </div>
          ) : null}
        </aside>
      </div>
    </>
  )
}

function toInput(lead: Lead): LeadInput {
  return {
    name: lead.name,
    company: lead.company ?? '',
    phone: lead.phone ?? '',
    email: lead.email ?? '',
    location: lead.location ?? '',
    jobType: lead.jobType ?? '',
    quantity: lead.quantity ?? '',
    description: lead.description ?? '',
    estimatedValue: lead.estimatedValue ?? '',
    source: lead.source,
    followUpOn: lead.followUpOn ?? '',
    assignedTo: lead.assignedTo ?? '',
  }
}

function FollowUp({ lead, today }: { lead: Lead; today: string }) {
  if (!lead.followUpOn) return <>—</>
  const due =
    lead.stage === 'won' || lead.stage === 'lost' ? null : followUpDue(lead.followUpOn, today)
  return (
    <span className={cn(due !== null && due > 0 && 'font-medium text-err')}>
      {formatDate(lead.followUpOn)}
      {due === null ? '' : due > 0 ? ` · lewat ${due} hari` : due === 0 ? ' · hari ini' : ''}
    </span>
  )
}

function Attachments({
  lead,
  canEdit,
  onSaved,
}: {
  lead: Lead
  canEdit: boolean
  onSaved: (lead: Lead) => Promise<void>
}) {
  const attach = useMutation({
    mutationFn: async (fileId: string) =>
      (
        await ok(client.api.leads[':id'].files.$post({ param: { id: lead.id }, json: { fileId } }))
      ).json(),
    onSuccess: onSaved,
  })
  const detach = useMutation({
    mutationFn: async (fileId: string) =>
      (
        await ok(
          client.api.leads[':id'].files[':fileId'].$delete({ param: { id: lead.id, fileId } }),
        )
      ).json(),
    onSuccess: onSaved,
  })
  if (!canEdit && lead.attachments.length === 0) return null
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Foto & gambar kerja</CardTitle>
      </CardHeader>
      {lead.attachments.length > 0 ? (
        <ul className="divide-y divide-divider border-b border-divider">
          {lead.attachments.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-5 py-2.5 text-sm">
              <Paperclip className="size-4 flex-none text-faint" aria-hidden="true" />
              <a
                href={fileUrl(f.id)}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 truncate font-medium text-accent-foreground hover:underline"
              >
                {f.name}
              </a>
              {canEdit ? (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Lepas ${f.name}`}
                  disabled={detach.isPending}
                  onClick={() => detach.mutate(f.id)}
                >
                  <X />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit ? (
        <div className="px-5 py-3">
          <FileAttachment
            kind="attachment"
            value={null}
            emptyLabel="Tambah foto atau gambar"
            disabled={attach.isPending}
            onChange={(file) => (file ? attach.mutate(file.id) : undefined)}
          />
        </div>
      ) : null}
    </Card>
  )
}

function Notes({
  lead,
  canEdit,
  onSaved,
}: {
  lead: Lead
  canEdit: boolean
  onSaved: (lead: Lead) => Promise<void>
}) {
  const [body, setBody] = useState('')
  const [followUpOn, setFollowUpOn] = useState('')
  const add = useMutation({
    mutationFn: async () =>
      (
        await ok(
          client.api.leads[':id'].notes.$post({
            param: { id: lead.id },
            json: { body, ...(followUpOn ? { followUpOn } : {}) },
          }),
        )
      ).json(),
    onSuccess: async (updated) => {
      await onSaved(updated)
      setBody('')
      setFollowUpOn('')
    },
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Riwayat follow-up</CardTitle>
      </CardHeader>
      {canEdit ? (
        <form
          className="grid grid-cols-1 gap-2 border-b border-divider px-5 py-4 [&>*]:min-w-0"
          onSubmit={(e) => {
            e.preventDefault()
            if (body.trim()) add.mutate()
          }}
        >
          <Textarea
            aria-label="Catatan follow-up"
            rows={2}
            placeholder="Mis. sudah telepon, minta survey Kamis"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={`follow-${lead.id}`}
              className="text-[13px] whitespace-nowrap text-muted-foreground"
            >
              Follow-up lagi
            </label>
            <Input
              id={`follow-${lead.id}`}
              type="date"
              value={followUpOn}
              onChange={(e) => setFollowUpOn(e.target.value)}
              className="h-8 w-40"
            />
            <Button
              type="submit"
              size="sm"
              className="ml-auto"
              disabled={!body.trim() || add.isPending}
            >
              Simpan
            </Button>
          </div>
          {add.error ? <p className="text-[13px] text-err">{add.error.message}</p> : null}
        </form>
      ) : null}
      <ol className="grid gap-4 px-5 py-4">
        {lead.notes.map((n) => (
          <li key={n.id} className="relative pl-5 text-[13px]">
            <span
              aria-hidden="true"
              className={cn(
                'absolute top-1.5 left-0 size-2 rounded-full',
                n.kind === 'note' ? 'bg-faint/60' : 'bg-primary/60',
              )}
            />
            <div className="font-medium text-foreground">
              {n.kind === 'created'
                ? 'Lead dicatat'
                : n.kind === 'stage' && n.toStage
                  ? leadStageMeta[n.toStage].label
                  : 'Catatan'}
              {n.kind === 'stage' && n.fromStage ? (
                <span className="font-normal text-faint">
                  {' '}
                  dari {leadStageMeta[n.fromStage].label}
                </span>
              ) : null}
            </div>
            <div className="text-faint">
              {n.actorName} ·{' '}
              <time dateTime={n.createdAt} title={formatTimestamp(n.createdAt)}>
                {formatRelative(n.createdAt)}
              </time>
            </div>
            {n.body ? (
              <p className="mt-1 whitespace-pre-line text-muted-foreground">{n.body}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </Card>
  )
}

function Field({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={className}>
      <dt className="mb-0.5 text-xs text-faint">{label}</dt>
      <dd className="m-0 text-muted-foreground">{children}</dd>
    </div>
  )
}
