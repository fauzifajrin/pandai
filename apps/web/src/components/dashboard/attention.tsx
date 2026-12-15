import { agingBucketLabel, agingBuckets } from '@fabrikasi/core/invoicing'
import { formatQty, formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, CircleCheck, Inbox, PackageMinus } from 'lucide-react'
import { agingColor, compactRupiah, Meter, SegmentedBar, Swatch } from '@/components/charts'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import type { Dashboard } from '@/lib/dashboard'
import { followUpDue, leadStageMeta } from '@/lib/leads'
import { projectStatusMeta } from '@/lib/projects'
import { cn } from '@/lib/utils'

const shortDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const dayMonth = (isoDate: string) => shortDate.format(new Date(`${isoDate}T00:00:00Z`))
const daysFrom = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** Lists to act on today: money to collect, quotes to chase, jobs, follow-ups and stock. */
export function Attention({ data }: { data: Dashboard }) {
  const cards = [
    data.aging ? <ReceivablesCard key="receivables" aging={data.aging} /> : null,
    data.quotes && (data.quotes.waiting > 0 || data.quotes.expired > 0) ? (
      <QuoteQueueCard key="quotes" quotes={data.quotes} />
    ) : null,
    data.running?.length ? <RunningProjectsCard key="projects" rows={data.running} /> : null,
    data.leadFollowUps?.length ? <LeadFollowUps key="leads" rows={data.leadFollowUps} /> : null,
    data.lowStock?.count ? <LowStockCard key="stock" stock={data.lowStock} /> : null,
  ].filter(Boolean)
  if (cards.length === 0) return null
  return (
    <section aria-labelledby="dashboard-attention" className="mb-8">
      <h2 id="dashboard-attention" className="mb-3 text-base font-semibold">
        Perlu perhatian
      </h2>
      <div className="grid gap-5 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        {cards}
      </div>
    </section>
  )
}

function CardLink({ to, search, children }: { to: string; search?: object; children: string }) {
  return (
    <Link
      to={to as never}
      search={search as never}
      className="text-[13px] font-medium text-accent-foreground"
    >
      {children}
    </Link>
  )
}

type Aging = NonNullable<Dashboard['aging']>

const bucketName = (b: (typeof agingBuckets)[number]) =>
  b === 'current' ? agingBucketLabel[b] : `Lewat ${agingBucketLabel[b]}`

function ReceivablesCard({ aging }: { aging: Aging }) {
  const total = Number(aging.total)
  const today = todayIn()
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div>
          <CardTitle>Piutang</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">Invoice belum lunas menurut umurnya.</p>
        </div>
        <CardLink to="/invoice/aging">Lihat aging</CardLink>
      </CardHeader>
      {total === 0 ? (
        <p className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-muted-foreground">
          <CircleCheck className="size-4 text-ok" aria-hidden="true" />
          Semua invoice sudah lunas.
        </p>
      ) : (
        <>
          <div className="px-5 pt-4">
            <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-semibold tracking-[-0.02em]">
                {formatRupiah(aging.total)}
              </span>
            </div>
            <SegmentedBar
              label="Piutang per umur"
              parts={agingBuckets.map((b) => ({
                key: b,
                label: bucketName(b),
                color: agingColor[b],
                value: Number(aging.buckets[b].amount),
              }))}
            />
            <ul className="mt-3 grid gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2">
              {agingBuckets.map((b) => (
                <li
                  key={b}
                  className={cn(
                    'flex items-center gap-2',
                    aging.buckets[b].count === 0 && 'text-faint',
                  )}
                >
                  <Swatch color={agingColor[b]} />
                  <span className="min-w-0 flex-1 truncate">{bucketName(b)}</span>
                  <span className="font-medium tabular-nums">
                    {compactRupiah(Number(aging.buckets[b].amount))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <h3 className="mt-4 border-t border-divider px-5 pt-3 pb-1 text-xs font-medium text-muted-foreground">
            Perlu ditagih
          </h3>
          <ul className="divide-y divide-divider">
            {aging.urgent.map((inv) => {
              const overdue = inv.daysOverdue
              const until = daysFrom(today, inv.dueDate)
              return (
                <li key={inv.id}>
                  <Link
                    to="/invoice/$id"
                    params={{ id: inv.id }}
                    className="flex items-center gap-4 px-5 py-2.5 no-underline hover:bg-subtle"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {inv.customerName}
                      </span>
                      <span className="block truncate text-xs text-faint">
                        {inv.number} · {inv.subject}
                      </span>
                    </span>
                    <span className="flex-none text-right">
                      <span className="block text-sm font-medium tabular-nums">
                        {formatRupiah(inv.balance)}
                      </span>
                      <span
                        className={cn(
                          'block text-xs',
                          overdue > 0 ? 'text-err' : until <= 7 ? 'text-warn' : 'text-faint',
                        )}
                      >
                        {overdue > 0
                          ? `Lewat ${overdue} hari`
                          : until === 0
                            ? 'Jatuh tempo hari ini'
                            : `Jatuh tempo ${dayMonth(inv.dueDate)}`}
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Card>
  )
}

type QuoteQueue = NonNullable<Dashboard['quotes']>

function QuoteQueueCard({ quotes }: { quotes: QuoteQueue }) {
  const today = todayIn()
  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader>
        <div>
          <CardTitle>Menunggu jawaban customer</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            {quotes.waiting
              ? `${quotes.waiting} penawaran terkirim yang masih berlaku.`
              : 'Penawaran terkirim yang masih berlaku.'}
          </p>
        </div>
        <CardLink to="/penawaran" search={{ status: 'sent', berlaku: 'masih' }}>
          Semua
        </CardLink>
      </CardHeader>
      {quotes.rows.length === 0 ? (
        <p className="flex flex-1 items-center justify-center px-5 py-10 text-sm text-muted-foreground">
          Tidak ada yang menunggu jawaban saat ini.
        </p>
      ) : null}
      <ul className="flex-1 divide-y divide-divider empty:hidden">
        {quotes.rows.map((q) => {
          const left = daysFrom(today, q.validUntil)
          return (
            <li key={q.id}>
              <Link
                to="/penawaran/$id"
                params={{ id: q.id }}
                className="flex items-center gap-4 px-5 py-2.5 no-underline hover:bg-subtle"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {q.customerName}
                  </span>
                  <span className="block truncate text-xs text-faint">
                    {q.number} · {q.subject}
                  </span>
                </span>
                <span className="flex-none text-right">
                  <span className="block text-sm font-medium tabular-nums">
                    {formatRupiah(q.total)}
                  </span>
                  <span className={cn('block text-xs', left <= 3 ? 'text-warn' : 'text-faint')}>
                    {left === 0
                      ? 'Berlaku sampai hari ini'
                      : `Berlaku s/d ${dayMonth(q.validUntil)}`}
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      {quotes.expired ? (
        <div className="flex items-start gap-2 border-t border-divider bg-subtle/60 px-5 py-3 text-[13px] text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 flex-none text-warn" aria-hidden="true" />
          <p>
            <Link
              to="/penawaran"
              search={{ status: 'sent', berlaku: 'lewat' }}
              className="font-medium text-foreground hover:underline"
            >
              {quotes.expired} penawaran lewat masa berlaku
            </Link>{' '}
            tanpa jawaban. Follow up ke customer, atau tandai ditolak supaya tingkat menang akurat.
          </p>
        </div>
      ) : null}
    </Card>
  )
}

type Running = NonNullable<Dashboard['running']>

function RunningProjectsCard({ rows }: { rows: Running }) {
  const today = todayIn()
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div>
          <CardTitle>Proyek berjalan</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">Progress terakhir dari lapangan.</p>
        </div>
        <CardLink to="/proyek">Semua proyek</CardLink>
      </CardHeader>
      <ul className="divide-y divide-divider">
        {rows.map((p) => {
          const late = p.targetDate !== null && p.targetDate < today
          return (
            <li key={p.id}>
              <Link
                to="/proyek/$id"
                params={{ id: p.id }}
                className="block px-5 py-3 no-underline hover:bg-subtle"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0 truncate text-sm font-medium text-foreground">
                    {p.name}
                  </span>
                  <span className="flex-none text-sm font-medium tabular-nums">
                    {p.progress === null ? '—' : `${p.progress}%`}
                  </span>
                </div>
                <Meter className="my-1.5" value={p.progress ?? 0} label={`Progress ${p.name}`} />
                <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-faint">
                  <span className="truncate">
                    {projectStatusMeta[p.status].label} · {p.customerName}
                  </span>
                  {p.targetDate ? (
                    <span className={cn('flex items-center gap-1', late && 'font-medium text-err')}>
                      {late ? <AlertTriangle className="size-3" aria-hidden="true" /> : null}
                      {late
                        ? `Lewat target ${dayMonth(p.targetDate)}`
                        : `Target ${dayMonth(p.targetDate)}`}
                    </span>
                  ) : null}
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** Open leads whose follow-up date has come. */
function LeadFollowUps({ rows }: { rows: NonNullable<Dashboard['leadFollowUps']> }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Follow-up lead</CardTitle>
        <CardLink to="/leads">Semua lead</CardLink>
      </CardHeader>
      <ul className="divide-y divide-divider">
        {rows.map((lead) => {
          const late = followUpDue(lead.followUpOn, todayIn()) ?? 0
          return (
            <li key={lead.id}>
              <Link
                to="/leads/$id"
                params={{ id: lead.id }}
                className="flex flex-wrap items-center gap-x-4 gap-y-0.5 px-5 py-3 no-underline hover:bg-subtle"
              >
                <Inbox className="size-4 flex-none text-faint" aria-hidden="true" />
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {lead.company ?? lead.name}
                  </span>
                  <span className="block truncate text-xs text-faint">
                    {leadStageMeta[lead.stage].label}
                    {lead.jobType ? ` · ${lead.jobType}` : ''}
                  </span>
                </span>
                <span
                  className={cn('text-[13px] font-medium', late > 0 ? 'text-err' : 'text-warn')}
                >
                  {late > 0 ? `Lewat ${late} hari` : 'Hari ini'}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

type LowStock = NonNullable<Dashboard['lowStock']>

function LowStockCard({ stock }: { stock: LowStock }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div>
          <CardTitle>Stok menipis</CardTitle>
          <p className="mt-0.5 text-[13px] text-faint">
            {stock.count} material di bawah batas minimum.
          </p>
        </div>
        <CardLink to="/stok">Stok material</CardLink>
      </CardHeader>
      <ul className="divide-y divide-divider">
        {stock.rows.map((item) => (
          <li key={item.id}>
            <Link
              to="/stok/$id"
              params={{ id: item.id }}
              className="flex items-center gap-4 px-5 py-2.5 no-underline hover:bg-subtle"
            >
              <PackageMinus className="size-4 flex-none text-faint" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                {item.name}
              </span>
              <span className="flex-none text-right text-[13px]">
                <span className="font-medium text-warn tabular-nums">
                  {formatQty(item.balance)} {item.unit}
                </span>
                {item.minQty !== null ? (
                  <span className="ml-1.5 text-faint">min {formatQty(item.minQty)}</span>
                ) : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}
