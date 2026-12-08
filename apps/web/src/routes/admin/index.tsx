import { phaseLabel, type SubscriptionPhase } from '@fabrikasi/core/plans'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Search, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { type PlatformTenantRow, phaseTone, planText, platformTenantsQuery } from '@/lib/platform'
import { formatDate, formatTimestampDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/admin/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(platformTenantsQuery),
  component: TenantsPage,
})

const filters: { key: SubscriptionPhase | 'all'; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'trial', label: phaseLabel.trial },
  { key: 'active', label: phaseLabel.active },
  { key: 'grace', label: phaseLabel.grace },
  { key: 'read_only', label: phaseLabel.read_only },
  { key: 'suspended', label: phaseLabel.suspended },
]

function TenantsPage() {
  const { data } = useSuspenseQuery(platformTenantsQuery)
  const [q, setQ] = useState('')
  const [phase, setPhase] = useState<SubscriptionPhase | 'all'>('all')
  const count = (key: SubscriptionPhase | 'all') =>
    key === 'all' ? data.length : data.filter((t) => t.state?.phase === key).length
  const needle = q.trim().toLowerCase()
  const rows = data.filter(
    (t) =>
      (phase === 'all' || t.state?.phase === phase) &&
      (!needle || [t.name, t.ownerEmail ?? ''].some((v) => v.toLowerCase().includes(needle))),
  )

  return (
    <>
      <PageHeader
        title="Tenant"
        description={`${data.length} usaha terdaftar · ${count('active')} berbayar aktif · ${count('trial')} masa coba`}
      />
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={phase === f.key}
              onClick={() => setPhase(f.key)}
              className={cn(
                'rounded-full border px-3 py-1 text-[13px] font-medium',
                phase === f.key
                  ? 'border-primary bg-accent text-accent-foreground'
                  : 'border-chrome bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              {f.label} <span className="tabular-nums text-faint">{count(f.key)}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <Input
            aria-label="Cari tenant"
            placeholder="Cari nama atau email owner"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>
      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Tidak ada tenant yang cocok.
          </p>
        ) : (
          <ul className="divide-y divide-divider">
            {rows.map((t) => (
              <TenantRow key={t.id} tenant={t} />
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function TenantRow({ tenant: t }: { tenant: PlatformTenantRow }) {
  return (
    <li>
      <Link
        to="/admin/$id"
        params={{ id: t.id }}
        className="grid gap-x-4 gap-y-1 px-5 py-3 text-sm no-underline hover:bg-hover sm:grid-cols-[minmax(0,1fr)_140px_150px_80px]"
      >
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <span className="truncate">{t.name}</span>
            {t.supportAccessUntil ? (
              <ShieldCheck
                className="size-4 flex-none text-primary"
                aria-label="Mengizinkan akses support"
              />
            ) : null}
          </span>
          <span className="block truncate text-[13px] text-muted-foreground">
            {t.ownerEmail ?? 'Tanpa owner'} · sejak {formatTimestampDate(t.createdAt)}
          </span>
        </span>
        <span className="text-ink-2">{planText(t.plan, t.cycle)}</span>
        <span className="flex flex-col items-start gap-0.5">
          {t.state ? (
            <>
              <Badge tone={phaseTone[t.state.phase]}>{phaseLabel[t.state.phase]}</Badge>
              <span className="text-xs text-faint">s.d. {formatDate(t.state.accessEnd)}</span>
            </>
          ) : (
            <Badge>Belum ada</Badge>
          )}
        </span>
        <span className="text-muted-foreground tabular-nums sm:text-right">
          {t.members} pengguna
        </span>
      </Link>
    </li>
  )
}
