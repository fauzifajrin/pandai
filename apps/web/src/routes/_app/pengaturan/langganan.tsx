import { formatRupiah } from '@fabrikasi/core/money'
import { addDays } from '@fabrikasi/core/numbering'
import {
  type AddonKey,
  addonKeys,
  addons,
  type BillingCycle,
  cycleLabel,
  daysBetween,
  isCreditedPeriod,
  normalizeAddons,
  type PlanKey,
  periodPrice,
  phaseLabel,
  planKeys,
  plans,
  SUBSCRIPTION_PPN_PERCENT,
  type SubscriptionPhase,
} from '@fabrikasi/core/plans'
import { formatBytes } from '@fabrikasi/core/uploads'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Check, CreditCard, Download, Landmark } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { type Billing, billingQuery, exportAllData, type SubscriptionInvoice } from '@/lib/billing'
import { requireCan, useTenant } from '@/lib/me'
import { formatDate, formatTimestampDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

type Search = { bayar?: string }

export const Route = createFileRoute('/_app/pengaturan/langganan')({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.bayar === 'string' ? { bayar: search.bayar } : {},
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'billing.manage'),
  loader: ({ context }) => context.queryClient.ensureQueryData(billingQuery),
  component: BillingPage,
})

const phaseTone: Record<SubscriptionPhase, 'info' | 'ok' | 'warn' | 'err'> = {
  trial: 'info',
  active: 'ok',
  grace: 'warn',
  read_only: 'err',
  suspended: 'err',
}

function statusText(b: Billing) {
  const { state, subscription, today } = b
  switch (state.phase) {
    case 'trial': {
      const left = daysBetween(today, subscription.trialEndsOn)
      return `Masa coba dengan fitur Pro sampai ${formatDate(subscription.trialEndsOn)}${
        left > 0 ? `, sisa ${left} hari` : ', berakhir hari ini'
      }. Pilih paket supaya tetap bisa dipakai setelahnya.`
    }
    case 'active':
      return subscription.cancelAtPeriodEnd
        ? `Aktif sampai ${formatDate(state.accessEnd)}, lalu berhenti. Setelah itu akun jadi baca saja.`
        : `Aktif sampai ${formatDate(state.accessEnd)}. Tagihan berikutnya dibuat 7 hari sebelumnya.`
    case 'grace':
      return `Langganan berakhir ${formatDate(state.accessEnd)} dan belum dibayar. Mulai ${formatDate(
        addDays(state.graceEnd, 1),
      )} akun jadi baca saja.`
    case 'read_only':
      return `Akun baca saja sejak ${formatDate(addDays(state.graceEnd, 1))}. Bayar tagihan untuk lanjut. Kalau tidak, data dihapus pada ${formatDate(state.deleteOn)}.`
    case 'suspended':
      return `Akun ditangguhkan${
        subscription.suspendReason ? `: ${subscription.suspendReason}` : ''
      }. Hubungi support Fabrikasi.`
  }
}

function BillingPage() {
  const search = Route.useSearch()
  const { data } = useSuspenseQuery({
    ...billingQuery,
    // Back from the payment page: the webhook usually lands within seconds.
    refetchInterval: (q) => (search.bayar && q.state.data?.openInvoice ? 4000 : false),
  })
  const plan = plans[data.state.plan]

  return (
    <div className="grid gap-5">
      {search.bayar && data.openInvoice ? (
        <p className="rounded-lg bg-info-bg px-4 py-3 text-sm text-info">
          Terima kasih. Status di sini berubah begitu pembayaran dikonfirmasi, biasanya dalam
          beberapa detik.
        </p>
      ) : null}

      <Card className="grid gap-4 p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-lg font-semibold">Paket {plan.name}</h2>
          <Badge tone={phaseTone[data.state.phase]}>{phaseLabel[data.state.phase]}</Badge>
          {data.state.current ? (
            <span className="text-sm text-muted-foreground">
              {cycleLabel[data.state.current.cycle]}
            </span>
          ) : null}
        </div>
        <p className="text-sm text-ink-2">{statusText(data)}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Meter
            label="Pengguna"
            used={data.usage.users + data.usage.pendingInvites}
            limit={data.limits.users}
            note={
              data.usage.pendingInvites > 0
                ? `termasuk ${data.usage.pendingInvites} undangan`
                : undefined
            }
          />
          <Meter
            label="Proyek aktif"
            used={data.usage.activeProjects}
            limit={data.limits.activeProjects}
          />
          <Meter
            label="Storage"
            used={data.usage.storageBytes}
            limit={data.limits.storageBytes}
            format={formatBytes}
          />
        </div>
      </Card>

      {data.openInvoice ? (
        <OpenInvoice invoice={data.openInvoice} transferInfo={data.transferInfo} />
      ) : null}

      <Plans data={data} />
      <History invoices={data.invoices} />
      <Leave data={data} />
    </div>
  )
}

function Meter({
  label,
  used,
  limit,
  note,
  format = (n: number) => n.toLocaleString('id-ID'),
}: {
  label: string
  used: number
  limit: number | null
  note?: string
  format?: (n: number) => string
}) {
  const share = limit ? Math.min(1, used / limit) : 0
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {format(used)} {limit === null ? '· tanpa batas' : `/ ${format(limit)}`}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-bg">
        <div
          className={cn('h-full rounded-full', share >= 1 ? 'bg-err' : 'bg-primary')}
          style={{ width: `${limit === null ? 0 : Math.max(share * 100, used > 0 ? 2 : 0)}%` }}
        />
      </div>
      {note ? <span className="text-xs text-faint">{note}</span> : null}
    </div>
  )
}

const periodText = (i: {
  plan: PlanKey
  cycle: BillingCycle
  addons: string[]
  periodStart: string
  periodEnd: string
}) =>
  `Paket ${plans[i.plan].name} ${cycleLabel[i.cycle].toLowerCase()}${normalizeAddons(i.addons)
    .map((k) => ` + ${addons[k].name}`)
    .join('')} · ${
    isCreditedPeriod(i)
      ? `${formatDate(i.periodStart)}, dipotongkan ke upgrade`
      : `${formatDate(i.periodStart)} – ${formatDate(i.periodEnd)}`
  }`

function OpenInvoice({
  invoice,
  transferInfo,
}: {
  invoice: SubscriptionInvoice
  transferInfo: string | null
}) {
  const [transfer, setTransfer] = useState(false)
  const pay = useMutation({
    mutationFn: async () =>
      (
        await ok(client.api.billing.invoices[':id'].pay.$post({ param: { id: invoice.id } }))
      ).json(),
    onSuccess: ({ url }) => {
      if (url) window.location.assign(url)
      else setTransfer(true)
    },
  })
  const credit = Number(invoice.credit)
  return (
    <Card id="tagihan" className="overflow-hidden">
      <CardHeader>
        <CardTitle>Tagihan {invoice.number}</CardTitle>
        <span className="text-[13px] text-muted-foreground">
          Bayar sebelum {formatDate(invoice.dueDate)}
        </span>
      </CardHeader>
      <div className="grid gap-4 p-5">
        <p className="text-sm text-ink-2">{periodText(invoice)}</p>
        <dl className="grid max-w-sm gap-1.5 text-sm">
          <Row
            label={invoice.addons.length ? 'Harga paket + add-on' : 'Harga paket'}
            value={formatRupiah(invoice.subtotal)}
          />
          {credit > 0 ? (
            <Row
              label="Potongan sisa langganan yang sudah dibayar"
              value={`− ${formatRupiah(invoice.credit)}`}
            />
          ) : null}
          <Row label={`PPN ${SUBSCRIPTION_PPN_PERCENT}%`} value={formatRupiah(invoice.ppn)} />
          <Row label="Total" value={formatRupiah(invoice.total)} strong />
        </dl>
        {pay.error ? <p className="text-sm text-err">{pay.error.message}</p> : null}
        {transfer && transferInfo ? (
          <div className="grid gap-1 rounded-lg bg-info-bg px-4 py-3 text-sm text-info">
            <span className="flex items-center gap-2 font-semibold">
              <Landmark className="size-4" aria-hidden="true" />
              Bayar lewat transfer
            </span>
            <span>{transferInfo}</span>
            <span>
              Jumlah {formatRupiah(invoice.total)}, berita transfer{' '}
              <strong className="font-semibold">{invoice.number}</strong>. Langganan aktif setelah
              transfer dikonfirmasi.
            </span>
          </div>
        ) : (
          <div>
            <Button variant="primary" disabled={pay.isPending} onClick={() => pay.mutate()}>
              <CreditCard aria-hidden="true" />
              Bayar sekarang
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        'flex justify-between gap-4',
        strong && 'border-t border-divider pt-1.5 font-semibold',
      )}
    >
      <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

const rank = (plan: PlanKey) => planKeys.indexOf(plan)

function Plans({ data }: { data: Billing }) {
  const queryClient = useQueryClient()
  const [cycle, setCycle] = useState<BillingCycle>(data.subscription.cycle)
  const [extras, setExtras] = useState<AddonKey[]>(data.subscription.addons)
  const { state, today, usage } = data
  const sameAddons = (list: readonly string[]) =>
    normalizeAddons(list).join() === normalizeAddons(extras).join()
  const choose = useMutation({
    mutationFn: async (plan: PlanKey) =>
      (
        await ok(client.api.billing.checkout.$post({ json: { plan, cycle, addons: extras } }))
      ).json(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['billing'] })
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      document.getElementById('tagihan')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
  })

  const startsWhen = (plan: PlanKey) => {
    if (state.readOnly) return 'Mulai hari ini setelah dibayar.'
    const addsAddon = extras.some((k) => !state.current?.addons.includes(k))
    if (
      state.current &&
      (rank(plan) > rank(state.current.plan) ||
        (rank(plan) === rank(state.current.plan) && addsAddon))
    ) {
      return 'Mulai hari ini. Sisa hari paket sekarang dipotong dari tagihan.'
    }
    if (state.phase === 'trial')
      return `Mulai ${formatDate(addDays(state.accessEnd, 1))}, setelah masa coba.`
    return `Mulai ${formatDate(addDays(state.accessEnd, 1))}.`
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Pilih paket</CardTitle>
        <fieldset className="flex rounded-lg bg-subtle p-0.5">
          <legend className="sr-only">Periode bayar</legend>
          {(['monthly', 'yearly'] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cycle === c}
              onClick={() => setCycle(c)}
              className={cn(
                'rounded-md px-3 py-1 text-[13px] font-medium',
                cycle === c
                  ? 'bg-card text-foreground shadow-card'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {cycleLabel[c]}
              {c === 'yearly' ? <span className="ml-1 text-primary">· gratis 2 bulan</span> : null}
            </button>
          ))}
        </fieldset>
      </CardHeader>
      <div className="grid gap-4 p-5 lg:grid-cols-3">
        {planKeys.map((key) => {
          const p = plans[key]
          const price = periodPrice(key, cycle)
          const current =
            state.current?.plan === key &&
            state.current.cycle === cycle &&
            sameAddons(state.current.addons)
          const pending =
            data.openInvoice?.plan === key &&
            data.openInvoice.cycle === cycle &&
            sameAddons(data.openInvoice.addons)
          const tooSmall =
            usage.users + usage.pendingInvites > p.limits.users ||
            (p.limits.activeProjects !== null && usage.activeProjects > p.limits.activeProjects)
          return (
            <div
              key={key}
              className={cn(
                'flex flex-col gap-3 rounded-xl border border-chrome p-4',
                (current || key === 'pro') && 'border-primary/40',
              )}
            >
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold">{p.name}</h3>
                  {key === 'pro' ? <Badge tone="info">Paling pas</Badge> : null}
                </div>
                <p className="text-[13px] text-muted-foreground">{p.audience}</p>
              </div>
              <div>
                <span className="text-xl font-semibold tabular-nums">{formatRupiah(price)}</span>
                <span className="text-sm text-muted-foreground">
                  {cycle === 'yearly' ? '/tahun' : '/bulan'}
                </span>
                <p className="text-xs text-faint">
                  {cycle === 'yearly'
                    ? `Setara ${formatRupiah(Math.round(price / 12))}/bulan · `
                    : ''}
                  belum PPN {SUBSCRIPTION_PPN_PERCENT}%
                </p>
              </div>
              <ul className="grid gap-1.5 text-sm">
                {p.highlights.map((h) => (
                  <li key={h} className="flex gap-2">
                    <Check className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />
                    {h}
                  </li>
                ))}
              </ul>
              <div className="mt-auto grid gap-2 pt-2">
                {tooSmall && !current ? (
                  <p className="text-xs text-warn">
                    Pemakaianmu melebihi batas paket ini. Data tetap ada, tapi tidak bisa menambah
                    pengguna atau proyek aktif.
                  </p>
                ) : null}
                {current ? (
                  <Button disabled>Paket sekarang</Button>
                ) : pending ? (
                  <Button
                    onClick={() =>
                      document.getElementById('tagihan')?.scrollIntoView({ behavior: 'smooth' })
                    }
                  >
                    Menunggu pembayaran
                  </Button>
                ) : (
                  <Button
                    variant={key === 'pro' ? 'primary' : 'default'}
                    disabled={choose.isPending || state.phase === 'suspended'}
                    onClick={() => choose.mutate(key)}
                  >
                    Pilih {p.name}
                  </Button>
                )}
                {!current && !pending ? (
                  <p className="text-xs text-faint">{startsWhen(key)}</p>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
      <div className="grid gap-2 border-t border-divider px-5 py-4">
        <h3 className="text-sm font-semibold">Add-on</h3>
        {addonKeys.map((k) => (
          <label key={k} className="flex cursor-pointer items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={extras.includes(k)}
              onChange={(e) =>
                setExtras(
                  normalizeAddons(
                    e.target.checked ? [...extras, k] : extras.filter((x) => x !== k),
                  ),
                )
              }
              className="mt-0.5 size-4 accent-[var(--color-primary)]"
            />
            <span>
              <span className="font-medium">{addons[k].name}</span>{' '}
              <span className="tabular-nums text-muted-foreground">
                + {formatRupiah(periodPrice('starter', cycle, [k]) - periodPrice('starter', cycle))}
                {cycle === 'yearly' ? '/tahun' : '/bulan'}
              </span>
              <span className="block text-[13px] text-muted-foreground">
                {addons[k].description}
                {state.addons.includes(k) && state.phase === 'trial'
                  ? ' Aktif selama masa coba.'
                  : ''}
              </span>
            </span>
          </label>
        ))}
        <p className="text-xs text-faint">
          Centang dulu, lalu pilih paket: add-on ikut di tagihan paket yang sama.
        </p>
      </div>
      {choose.error ? <p className="px-5 pb-5 text-sm text-err">{choose.error.message}</p> : null}
      <p className="border-t border-divider px-5 py-3 text-xs text-faint">
        Harga flat per perusahaan, bukan per pengguna. Hari ini {formatDate(today)}.
      </p>
    </Card>
  )
}

function History({ invoices }: { invoices: SubscriptionInvoice[] }) {
  if (invoices.length === 0) return null
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Riwayat tagihan</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-divider">
        {invoices.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{i.number}</span>
              <span className="block text-[13px] text-muted-foreground">{periodText(i)}</span>
            </span>
            <span className="tabular-nums">{formatRupiah(i.total)}</span>
            {i.status === 'paid' ? (
              <Badge tone="ok">Lunas {i.paidAt ? formatTimestampDate(i.paidAt) : ''}</Badge>
            ) : (
              <Badge tone="warn">Belum dibayar</Badge>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Leave({ data }: { data: Billing }) {
  const queryClient = useQueryClient()
  const org = useTenant()
  const toggle = useMutation({
    mutationFn: async (cancel: boolean) =>
      cancel
        ? (await ok(client.api.billing.cancel.$post())).json()
        : (await ok(client.api.billing.resume.$post())).json(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['billing'] }),
  })
  const exporting = useMutation({ mutationFn: () => exportAllData(org?.name ?? 'Fabrikasi') })
  const { cancelAtPeriodEnd } = data.subscription

  return (
    <Card className="grid gap-4 p-5">
      <div className="grid gap-1">
        <h2 className="text-sm font-semibold">Data &amp; berhenti berlangganan</h2>
        <p className="text-sm text-muted-foreground">
          Kalau langganan berhenti, akun jadi baca saja setelah masa tenggang 7 hari. Data tetap
          bisa dilihat dan diekspor, lalu dihapus 90 hari kemudian.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={exporting.isPending} onClick={() => exporting.mutate()}>
          <Download aria-hidden="true" />
          {exporting.isPending ? 'Menyiapkan…' : 'Ekspor semua data (.xlsx)'}
        </Button>
        {data.state.phase === 'suspended' ? null : cancelAtPeriodEnd ? (
          <Button disabled={toggle.isPending} onClick={() => toggle.mutate(false)}>
            Lanjutkan langganan
          </Button>
        ) : (
          <Button
            variant="ghost"
            disabled={toggle.isPending}
            onClick={() => {
              if (
                window.confirm(
                  `Berhenti berlangganan? Akun tetap bisa dipakai sampai ${formatDate(
                    data.state.accessEnd,
                  )}, lalu jadi baca saja.`,
                )
              )
                toggle.mutate(true)
            }}
          >
            Berhenti berlangganan
          </Button>
        )}
      </div>
      {exporting.error ? <p className="text-sm text-err">{exporting.error.message}</p> : null}
    </Card>
  )
}
