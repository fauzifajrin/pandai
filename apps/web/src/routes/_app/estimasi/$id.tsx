import { type CostTotals, type JobKind, jobKindLabel, jobKinds } from '@fabrikasi/core/costing'
import { formatRupiah } from '@fabrikasi/core/money'
import type { EstimateData } from '@fabrikasi/core/schemas'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { CopyPlus, FileText, LayoutTemplate, Lock, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { EstimateEditor } from '@/components/estimate-editor'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import {
  type EstimateDetail,
  estimateQuery,
  estimateToInput,
  materialsQuery,
  serviceRatesQuery,
} from '@/lib/estimates'
import { requireCan, useCan } from '@/lib/me'
import { formatTimestampDate, quoteStatusMeta } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/estimasi/$id')({
  validateSearch: (search: Record<string, unknown>): { versi?: number } => {
    const v = Number(search.versi)
    return Number.isInteger(v) && v > 0 ? { versi: v } : {}
  },
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'costing.view'),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, params, deps }) =>
    Promise.all([
      queryClient.ensureQueryData(estimateQuery(params.id, deps.versi)),
      queryClient.ensureQueryData(materialsQuery),
      queryClient.ensureQueryData(serviceRatesQuery),
    ]),
  component: EstimatePage,
})

function EstimatePage() {
  const { id } = Route.useParams()
  const { versi } = Route.useSearch()
  const { data: estimate } = useSuspenseQuery(estimateQuery(id, versi))
  const { data: materials } = useSuspenseQuery(materialsQuery)
  const { data: rates } = useSuspenseQuery(serviceRatesQuery)
  const can = useCan()
  const canEdit = can('costing.edit')
  const { data: customers = [] } = useQuery({ ...customersQuery, enabled: can('customers.view') })
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [templateOpen, setTemplateOpen] = useState(false)
  const v = estimate.version
  const readOnly = !canEdit || !v.latest || v.locked

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['costing'] })
  const save = useMutation({
    mutationFn: async (json: EstimateData) =>
      (await ok(client.api.estimates[':id'].$put({ param: { id }, json }))).json(),
    onSuccess: async (detail) => {
      queryClient.setQueryData(estimateQuery(id).queryKey, detail)
      await refresh()
    },
  })
  const newVersion = useMutation({
    mutationFn: async (fromVersion?: number) =>
      (
        await ok(
          client.api.estimates[':id'].versions.$post({
            param: { id },
            json: fromVersion ? { fromVersion } : {},
          }),
        )
      ).json(),
    onSuccess: async () => {
      await refresh()
      await navigate({ to: '/estimasi/$id', params: { id }, search: {} })
    },
  })
  const makeQuote = useMutation({
    mutationFn: async () =>
      (await ok(client.api.estimates[':id'].quote.$post({ param: { id }, json: {} }))).json(),
    onSuccess: async (quote) => {
      await refresh()
      await queryClient.invalidateQueries({ queryKey: ['quotes'] })
      await navigate({ to: '/penawaran/$id', params: { id: quote.id } })
    },
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.estimates[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      await navigate({ to: '/estimasi' })
      await refresh()
    },
  })

  const actionError = newVersion.error ?? makeQuote.error ?? remove.error
  const lockedBy = estimate.quotes.filter((q) => q.version === v.version)
  const totals: CostTotals = {
    totalWeight: v.totalWeight,
    materialCost: v.materialCost,
    consumableCost: v.consumableCost,
    laborCost: v.laborCost,
    subcontractCost: v.subcontractCost,
    transportCost: v.transportCost,
    otherCost: v.otherCost,
    directCost: v.directCost,
    overhead: v.overhead,
    hpp: v.hpp,
    sellingPrice: v.sellingPrice,
    margin: v.margin,
    marginPercent: v.marginPercent,
  }

  return (
    <>
      <Breadcrumb
        items={[{ label: 'Estimasi HPP', to: '/estimasi' }, { label: estimate.number }]}
      />
      <PageHeader
        title={estimate.name}
        description={[
          estimate.number,
          jobKindLabel[estimate.kind],
          estimate.customerName ?? 'customer belum ditentukan',
        ].join(' · ')}
        actions={
          canEdit ? (
            <>
              <Button onClick={() => setTemplateOpen((o) => !o)}>
                <LayoutTemplate aria-hidden="true" />
                Simpan jadi template
              </Button>
              <Button
                disabled={newVersion.isPending}
                onClick={() => newVersion.mutate(v.latest ? undefined : v.version)}
              >
                <CopyPlus aria-hidden="true" />
                {v.latest ? 'Versi baru' : `Lanjutkan dari v${v.version}`}
              </Button>
              {estimate.quotes.length === 0 ? (
                <Button
                  variant="danger"
                  size="icon"
                  aria-label="Hapus estimasi"
                  title="Hapus estimasi"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (
                      window.confirm(`Hapus estimasi ${estimate.number} beserta semua versinya?`)
                    ) {
                      remove.mutate()
                    }
                  }}
                >
                  <Trash2 />
                </Button>
              ) : null}
            </>
          ) : null
        }
      />

      {actionError ? (
        <p
          role="alert"
          className="mb-4 rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err"
        >
          {actionError.message}
        </p>
      ) : null}

      {templateOpen ? (
        <TemplateForm estimate={estimate} onDone={() => setTemplateOpen(false)} />
      ) : null}

      <nav aria-label="Versi estimasi" className="mb-4 flex flex-wrap items-center gap-1.5">
        {estimate.versions.map((ver, i) => (
          <Link
            key={ver.id}
            to="/estimasi/$id"
            params={{ id }}
            search={i === 0 ? {} : { versi: ver.version }}
            aria-current={ver.version === v.version ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[13px] tabular-nums',
              ver.version === v.version
                ? 'border-primary bg-accent-tint/60 font-medium text-foreground'
                : 'border-border text-muted-foreground hover:bg-subtle',
            )}
          >
            {ver.locked ? <Lock className="size-3" aria-label="dikunci" /> : null}v{ver.version}
            <span className="text-faint">· {formatRupiah(ver.sellingPrice)}</span>
            {i === 0 ? <span className="text-faint">· terbaru</span> : null}
          </Link>
        ))}
      </nav>

      {v.locked && v.latest ? (
        <Notice>
          Versi ini sudah jadi penawaran {lockedBy.map((q) => q.number).join(', ')}, jadi angkanya
          dikunci.
          {canEdit ? ' Buat versi baru untuk menghitung ulang.' : ''}
        </Notice>
      ) : null}
      {!v.latest ? (
        <Notice>
          Ini versi lama (v{v.version}, {formatTimestampDate(v.createdAt)}). Versi terbaru v
          {estimate.versions[0]?.version}.
        </Notice>
      ) : null}

      <EstimateEditor
        key={`${v.id}-${v.updatedAt}`}
        defaultValues={estimateToInput(estimate)}
        materials={materials}
        rates={rates}
        customers={
          estimate.customerId && !customers.some((c) => c.id === estimate.customerId)
            ? [...customers, { id: estimate.customerId, name: estimate.customerName ?? '' }]
            : customers
        }
        snapshot={{ lines: v.lines, totals }}
        readOnly={readOnly}
        pending={save.isPending}
        error={save.error?.message}
        onSubmit={(data) => save.mutate(data)}
        footer={({ dirty }) => (
          <>
            {v.latest && canEdit && can('quotes.edit') ? (
              <QuoteAction
                dirty={dirty}
                hasCustomer={!!estimate.customerId}
                priced={Number(v.sellingPrice) > 0}
                pending={makeQuote.isPending}
                onMake={() => {
                  if (
                    window.confirm(
                      `Buat penawaran draft ${formatRupiah(v.sellingPrice)} dari v${v.version}? Rincian HPP tidak ikut ke penawaran.`,
                    )
                  ) {
                    makeQuote.mutate()
                  }
                }}
              />
            ) : null}
            {estimate.quotes.length ? (
              <div className="grid gap-1.5 pt-1">
                <span className="text-xs text-faint">Penawaran dari estimasi ini</span>
                {estimate.quotes.map((q) => {
                  const meta = quoteStatusMeta(q.status, '9999-12-31', '0000-01-01')
                  return (
                    <Link
                      key={q.id}
                      to="/penawaran/$id"
                      params={{ id: q.id }}
                      className="flex items-center justify-between gap-2 text-[13px] hover:text-accent-foreground"
                    >
                      <span className="truncate tabular-nums">
                        {q.number} <span className="text-faint">· v{q.version}</span>
                      </span>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </Link>
                  )
                })}
              </div>
            ) : null}
          </>
        )}
      />
    </>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-4 flex items-start gap-2 rounded-lg border border-info/20 bg-info-bg px-4 py-3 text-sm text-info">
      <Lock className="mt-0.5 size-4 flex-none" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

function QuoteAction({
  dirty,
  hasCustomer,
  priced,
  pending,
  onMake,
}: {
  dirty: boolean
  hasCustomer: boolean
  priced: boolean
  pending: boolean
  onMake: () => void
}) {
  const blocker = dirty
    ? 'Simpan dulu perubahannya.'
    : !hasCustomer
      ? 'Pilih customer lalu simpan dulu.'
      : !priced
        ? 'Harga jual masih 0.'
        : null
  return (
    <>
      <Button className="w-full" disabled={!!blocker || pending} onClick={onMake}>
        <FileText aria-hidden="true" />
        {pending ? 'Membuat…' : 'Buat penawaran'}
      </Button>
      <p className="text-xs text-faint">
        {blocker ?? 'Penawaran berisi satu baris harga borongan; HPP tidak ikut.'}
      </p>
    </>
  )
}

function TemplateForm({ estimate, onDone }: { estimate: EstimateDetail; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(estimate.name)
  const idPrefix = `template-${estimate.id}`
  const [kind, setKind] = useState<JobKind>(estimate.kind)
  const save = useMutation({
    mutationFn: async () =>
      (
        await ok(
          client.api.estimates[':id'].template.$post({
            param: { id: estimate.id },
            json: { name, kind, version: estimate.version.version },
          }),
        )
      ).json(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['costing', 'templates'] })
      onDone()
    },
  })
  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle>Simpan v{estimate.version.version} jadi template</CardTitle>
      </CardHeader>
      <form
        className="flex flex-wrap items-end gap-3 p-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) save.mutate()
        }}
      >
        <Field id={`${idPrefix}-name`} label="Nama template" className="min-w-0 flex-1 basis-60">
          <Input
            id={`${idPrefix}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </Field>
        <Field id={`${idPrefix}-kind`} label="Jenis">
          <Select
            id={`${idPrefix}-kind`}
            value={kind}
            onChange={(e) => setKind(e.target.value as JobKind)}
          >
            {jobKinds.map((k) => (
              <option key={k} value={k}>
                {jobKindLabel[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Button onClick={onDone}>Batal</Button>
        <Button type="submit" variant="primary" disabled={save.isPending || !name.trim()}>
          {save.isPending ? 'Menyimpan…' : 'Simpan template'}
        </Button>
        {save.error ? <p className="w-full text-sm text-err">{save.error.message}</p> : null}
        {save.isSuccess ? null : (
          <p className="w-full text-[13px] text-faint">
            Baris, harga satuan, overhead, dan keuntungan disimpan. Saat dipakai, harga material
            mengikuti katalog terbaru.
          </p>
        )}
      </form>
    </Card>
  )
}
