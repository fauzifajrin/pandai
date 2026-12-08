import { useSuspenseInfiniteQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { History } from 'lucide-react'
import { Field } from '@/components/form-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import {
  type AuditRow,
  auditActionLabel,
  auditEntities,
  auditQuery,
  fieldLabel,
  formatAuditValue,
  isHiddenField,
} from '@/lib/audit'
import { requireCan } from '@/lib/me'
import { formatTimestamp } from '@/lib/quotes'

type Search = { jenis?: string; oleh?: string }

export const Route = createFileRoute('/_app/pengaturan/aktivitas')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.jenis === 'string' && search.jenis in auditEntities
      ? { jenis: search.jenis }
      : {}),
    ...(typeof search.oleh === 'string' && search.oleh ? { oleh: search.oleh } : {}),
  }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'audit.view'),
  loaderDeps: ({ search }) => search,
  loader: ({ context, deps }) =>
    context.queryClient.ensureInfiniteQueryData(
      auditQuery({ entity: deps.jenis, actor: deps.oleh }),
    ),
  component: AuditPage,
})

function AuditPage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = useSuspenseInfiniteQuery(
    auditQuery({ entity: search.jenis, actor: search.oleh }),
  )
  const rows = data.pages.flatMap((p) => p.rows)
  const actors = data.pages[0]?.actors ?? []
  const setFilter = (next: Search) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field id="audit-entity" label="Jenis data">
          <Select
            id="audit-entity"
            value={search.jenis ?? ''}
            onChange={(e) => setFilter({ jenis: e.target.value || undefined })}
            className="min-w-44"
          >
            <option value="">Semua</option>
            {Object.entries(auditEntities).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="audit-actor" label="Oleh">
          <Select
            id="audit-actor"
            value={search.oleh ?? ''}
            onChange={(e) => setFilter({ oleh: e.target.value || undefined })}
            className="min-w-44"
          >
            <option value="">Semua orang</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <p className="ml-auto text-[13px] text-faint">
          Tercatat otomatis dan tidak bisa diubah atau dihapus.
        </p>
      </div>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-12 text-center text-sm text-muted-foreground">
            <History className="size-6 text-faint" aria-hidden="true" />
            Belum ada aktivitas yang cocok.
          </div>
        ) : (
          <ul className="divide-y divide-divider">
            {rows.map((row) => (
              <AuditItem key={row.id} row={row} />
            ))}
          </ul>
        )}
      </Card>

      {hasNextPage ? (
        <Button
          className="justify-self-center"
          disabled={isFetchingNextPage}
          onClick={() => fetchNextPage()}
        >
          {isFetchingNextPage ? 'Memuat…' : 'Muat lebih banyak'}
        </Button>
      ) : null}
    </div>
  )
}

function AuditItem({ row }: { row: AuditRow }) {
  const entity: (typeof auditEntities)[string] = auditEntities[row.entity] ?? {
    label: row.entity,
  }
  const changes = Object.entries(row.changes).filter(([key, value]) =>
    row.action === 'update'
      ? !key.endsWith('_at') && !key.endsWith('_id')
      : !isHiddenField(key, value),
  )
  const page = row.action !== 'delete' && row.entityId ? entity.to : undefined
  return (
    <li className="px-5 py-3.5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0">
          <span className="font-medium">{row.actorName ?? 'Sistem'}</span>{' '}
          <span className="text-muted-foreground">
            {entity.verb ?? auditActionLabel[row.action]}
          </span>{' '}
          <span className="text-muted-foreground">{entity.label.toLowerCase()}</span>{' '}
          {page && row.entityId ? (
            <Link
              to={page}
              params={{ id: row.entityId }}
              className="font-medium text-accent-foreground hover:underline"
            >
              {row.label ?? 'tanpa nama'}
            </Link>
          ) : (
            <span className="font-medium">{row.label ?? ''}</span>
          )}
          {row.impersonatorId ? (
            <Badge tone="warn" className="ml-2">
              lewat dukungan platform
            </Badge>
          ) : null}
        </p>
        <time dateTime={row.at} className="text-[13px] whitespace-nowrap text-faint tabular-nums">
          {formatTimestamp(row.at)}
        </time>
      </div>
      {changes.length > 0 ? (
        <dl className="mt-2 grid gap-1 text-[13px] sm:grid-cols-[minmax(8rem,max-content)_1fr] sm:gap-x-4">
          {changes.slice(0, 8).map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">{fieldLabel(key)}</dt>
              <dd className="min-w-0 break-words">
                {row.action === 'update' && Array.isArray(value) ? (
                  <>
                    <span className="text-muted-foreground line-through decoration-faint">
                      {formatAuditValue(key, value[0])}
                    </span>
                    <span aria-hidden="true" className="px-1.5 text-faint">
                      →
                    </span>
                    <span className="sr-only">menjadi</span>
                    <span>{formatAuditValue(key, value[1])}</span>
                  </>
                ) : (
                  formatAuditValue(key, value)
                )}
              </dd>
            </div>
          ))}
          {changes.length > 8 ? (
            <p className="text-faint sm:col-span-2">dan {changes.length - 8} kolom lain</p>
          ) : null}
        </dl>
      ) : null}
    </li>
  )
}
