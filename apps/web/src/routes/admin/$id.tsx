import { formatRupiah } from '@fabrikasi/core/money'
import { addDays } from '@fabrikasi/core/numbering'
import { isCreditedPeriod, phaseLabel, plans } from '@fabrikasi/core/plans'
import { formatBytes } from '@fabrikasi/core/uploads'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { LogIn, ShieldCheck, Trash2 } from 'lucide-react'
import { type FormEvent, type ReactNode, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { phaseTone, planText, platformTenantQuery } from '@/lib/platform'
import { formatDate, formatTimestamp, formatTimestampDate } from '@/lib/quotes'

export const Route = createFileRoute('/admin/$id')({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(platformTenantQuery(params.id)),
  component: TenantPage,
})

function TenantPage() {
  const { id } = Route.useParams()
  const { data: t } = useSuspenseQuery(platformTenantQuery(id))
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['platform'] })
  const param = { param: { id } }

  const enter = useMutation({
    mutationFn: async () =>
      (await ok(client.api.platform.tenants[':id'].enter.$post(param))).json(),
    // A fresh start inside the tenant: nothing cached from elsewhere.
    onSuccess: () => window.location.assign('/dashboard'),
  })

  return (
    <>
      <Breadcrumb items={[{ label: 'Tenant', to: '/admin' }, { label: t.name }]} />
      <PageHeader
        title={t.name}
        description={`${t.ownerEmail ?? 'Tanpa owner'} · terdaftar ${formatTimestampDate(t.createdAt)}`}
        actions={
          t.supportAccessUntil && t.state.phase !== 'suspended' ? (
            <Button variant="primary" disabled={enter.isPending} onClick={() => enter.mutate()}>
              <LogIn aria-hidden="true" />
              Masuk sebagai support
            </Button>
          ) : null
        }
      />
      {enter.error ? <p className="mb-4 text-sm text-err">{enter.error.message}</p> : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 content-start gap-5">
          <Card className="grid gap-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">Paket {plans[t.state.plan].name}</h2>
              <Badge tone={phaseTone[t.state.phase]}>{phaseLabel[t.state.phase]}</Badge>
              {t.cancelAtPeriodEnd ? <Badge tone="warn">Berhenti di akhir periode</Badge> : null}
            </div>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Item label="Paket berikutnya">{planText(t.plan, t.cycle)}</Item>
              <Item label="Masa coba sampai">
                {t.trialEndsOn ? formatDate(t.trialEndsOn) : '—'}
              </Item>
              <Item label="Dibayar sampai">{t.paidThrough ? formatDate(t.paidThrough) : '—'}</Item>
              <Item label="Akses penuh sampai">{formatDate(t.state.accessEnd)}</Item>
              <Item label="Baca saja mulai">{formatDate(addDays(t.state.graceEnd, 1))}</Item>
              <Item label="Dihapus pada">{formatDate(t.state.deleteOn)}</Item>
              <Item label="Pengguna">
                {t.usage.users} anggota
                {t.usage.pendingInvites ? ` + ${t.usage.pendingInvites} undangan` : ''}
              </Item>
              <Item label="Proyek aktif">{t.usage.activeProjects}</Item>
              <Item label="Storage">{formatBytes(t.usage.storageBytes)}</Item>
            </dl>
            {t.suspendReason ? (
              <p className="rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
                Ditangguhkan: {t.suspendReason}
              </p>
            ) : null}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Tagihan langganan</CardTitle>
            </CardHeader>
            {t.invoices.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">Belum ada tagihan.</p>
            ) : (
              <ul className="divide-y divide-divider">
                {t.invoices.map((i) => (
                  <InvoiceRow key={i.id} tenantId={id} invoice={i} onDone={refresh} />
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card className="grid gap-2 p-5 text-sm">
            <h2 className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="size-4 text-faint" aria-hidden="true" />
              Akses support
            </h2>
            <p className="text-muted-foreground">
              {t.supportAccessUntil
                ? `Tenant mengizinkan sampai ${formatTimestamp(t.supportAccessUntil)}. Setiap langkah di dalam tercatat di log aktivitas mereka.`
                : 'Belum diizinkan. Owner atau admin tenant bisa membukanya di Pengaturan → Pengguna & akses.'}
            </p>
          </Card>
          <TrialCard id={id} onDone={refresh} />
          <SuspendCard id={id} suspended={t.state.phase === 'suspended'} onDone={refresh} />
          {t.purgeable ? <PurgeCard id={id} name={t.name} /> : null}
        </div>
      </div>
    </>
  )
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  )
}

function InvoiceRow({
  tenantId,
  invoice: i,
  onDone,
}: {
  tenantId: string
  invoice: {
    id: string
    number: string
    plan: keyof typeof plans
    periodStart: string
    periodEnd: string
    total: string
    status: string
    paidAt: string | null
    paidVia: string | null
  }
  onDone: () => Promise<void>
}) {
  const confirm = useMutation({
    mutationFn: async () =>
      (
        await ok(
          client.api.platform.tenants[':id'].invoices[':invoiceId'].confirm.$post({
            param: { id: tenantId, invoiceId: i.id },
          }),
        )
      ).json(),
    onSuccess: onDone,
  })
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{i.number}</span>
        <span className="block text-[13px] text-muted-foreground">
          {plans[i.plan].name} · {formatDate(i.periodStart)}
          {isCreditedPeriod(i) ? ', dipotongkan ke upgrade' : ` – ${formatDate(i.periodEnd)}`}
        </span>
      </span>
      <span className="tabular-nums">{formatRupiah(i.total)}</span>
      {i.status === 'paid' ? (
        <Badge tone="ok">
          Lunas {i.paidAt ? formatTimestampDate(i.paidAt) : ''} · {i.paidVia}
        </Badge>
      ) : i.status === 'open' ? (
        <Button
          size="sm"
          disabled={confirm.isPending}
          onClick={() => {
            if (window.confirm(`Transfer ${formatRupiah(i.total)} untuk ${i.number} sudah masuk?`))
              confirm.mutate()
          }}
        >
          Konfirmasi transfer
        </Button>
      ) : (
        <Badge>Dibatalkan</Badge>
      )}
      {confirm.error ? <span className="w-full text-err">{confirm.error.message}</span> : null}
    </li>
  )
}

function TrialCard({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const [days, setDays] = useState('7')
  const extend = useMutation({
    mutationFn: async () =>
      (
        await ok(
          client.api.platform.tenants[':id'].trial.$post({
            param: { id },
            json: { days: Number(days) },
          }),
        )
      ).json(),
    onSuccess: onDone,
  })
  return (
    <Card className="grid gap-3 p-5">
      <h2 className="text-sm font-semibold">Perpanjang masa coba</h2>
      <form
        className="flex items-end gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          extend.mutate()
        }}
      >
        <Field id="trial-days" label="Tambah hari" className="w-28">
          <Input
            id="trial-days"
            type="number"
            min={1}
            max={90}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={extend.isPending}>
          Perpanjang
        </Button>
      </form>
      {extend.error ? <p className="text-sm text-err">{extend.error.message}</p> : null}
    </Card>
  )
}

function SuspendCard({
  id,
  suspended,
  onDone,
}: {
  id: string
  suspended: boolean
  onDone: () => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const toggle = useMutation({
    mutationFn: async () =>
      suspended
        ? (await ok(client.api.platform.tenants[':id'].unsuspend.$post({ param: { id } }))).json()
        : (
            await ok(
              client.api.platform.tenants[':id'].suspend.$post({ param: { id }, json: { reason } }),
            )
          ).json(),
    onSuccess: async () => {
      setReason('')
      await onDone()
    },
  })
  return (
    <Card className="grid gap-3 p-5">
      <h2 className="text-sm font-semibold">
        {suspended ? 'Buka lagi akses' : 'Tangguhkan tenant'}
      </h2>
      <p className="text-[13px] text-muted-foreground">
        {suspended
          ? 'Anggota tenant bisa masuk dan bekerja lagi.'
          : 'Semua anggota tidak bisa membuka data sampai dibuka lagi. Kunjungan support ikut berakhir.'}
      </p>
      <form
        className="grid gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          toggle.mutate()
        }}
      >
        {suspended ? null : (
          <Field id="suspend-reason" label="Alasan">
            <Input
              id="suspend-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Mis. penyalahgunaan, permintaan owner"
            />
          </Field>
        )}
        <div>
          <Button type="submit" disabled={toggle.isPending || (!suspended && !reason.trim())}>
            {suspended ? 'Buka akses' : 'Tangguhkan'}
          </Button>
        </div>
      </form>
      {toggle.error ? <p className="text-sm text-err">{toggle.error.message}</p> : null}
    </Card>
  )
}

function PurgeCard({ id, name }: { id: string; name: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [typed, setTyped] = useState('')
  const purge = useMutation({
    mutationFn: async () =>
      (
        await ok(
          client.api.platform.tenants[':id'].$delete({
            param: { id },
            json: { confirmName: typed },
          }),
        )
      ).json(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['platform'] })
      await navigate({ to: '/admin' })
    },
  })
  return (
    <Card className="grid gap-3 border-err/30 p-5">
      <h2 className="text-sm font-semibold text-err">Hapus semua data</h2>
      <p className="text-[13px] text-muted-foreground">
        Masa retensi 90 hari sudah lewat. Semua data dan file tenant ini dihapus permanen. Ketik{' '}
        <strong className="font-semibold text-foreground">{name}</strong> untuk lanjut.
      </p>
      <Input aria-label="Nama tenant" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div>
        <Button
          variant="danger"
          className="border border-err/30"
          disabled={purge.isPending || typed.trim() !== name}
          onClick={() => purge.mutate()}
        >
          <Trash2 aria-hidden="true" />
          Hapus permanen
        </Button>
      </div>
      {purge.error ? <p className="text-sm text-err">{purge.error.message}</p> : null}
    </Card>
  )
}
