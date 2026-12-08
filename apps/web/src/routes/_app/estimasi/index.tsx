import { type JobKind, jobKindLabel, jobKinds } from '@fabrikasi/core/costing'
import { formatQty, formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FileSpreadsheet, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { EstimateTabs } from '@/components/estimate-tabs'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { type EstimateList, estimatesQuery } from '@/lib/estimates'
import { downloadXlsx } from '@/lib/excel'
import { requireCan, useCan } from '@/lib/me'
import { formatTimestampDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/estimasi/')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'costing.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(estimatesQuery()),
  component: EstimatesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 text-muted-foreground first:pl-5 last:pr-5'

type Row = EstimateList[number]

/** Margin as a share of the selling price, "16,7%". */
function marginOf(r: Row) {
  const price = Number(r.sellingPrice)
  if (price <= 0) return null
  const margin = sumDecimals([r.sellingPrice, `-${r.hpp}`])
  return { margin, percent: (Number(margin) / price) * 100 }
}

const percent = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })

function EstimatesPage() {
  const { data } = useSuspenseQuery(estimatesQuery())
  const can = useCan()
  const canEdit = can('costing.edit')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<JobKind | ''>('')
  const needle = q.trim().toLowerCase()
  const rows = data.filter(
    (r) =>
      (!kind || r.kind === kind) &&
      (!needle ||
        [r.number, r.name, r.customerName ?? ''].some((v) => v.toLowerCase().includes(needle))),
  )

  return (
    <>
      <PageHeader
        title="Estimasi HPP"
        description="Hitung biaya material, upah, dan overhead sebelum kasih harga ke customer."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportRows(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {canEdit ? (
              <Link to="/estimasi/baru" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden="true" />
                Buat estimasi
              </Link>
            ) : null}
          </>
        }
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <EstimateTabs />
        <div className="mb-4 flex w-full flex-wrap gap-2 sm:w-auto">
          <Select
            aria-label="Jenis pekerjaan"
            className="w-auto"
            value={kind}
            onChange={(e) => setKind(e.target.value as JobKind | '')}
          >
            <option value="">Semua jenis</option>
            {jobKinds.map((k) => (
              <option key={k} value={k}>
                {jobKindLabel[k]}
              </option>
            ))}
          </Select>
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Cari estimasi"
              placeholder="Cari nomor, pekerjaan, customer"
              className="pl-9"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {needle || kind
            ? 'Tidak ada estimasi yang cocok.'
            : canEdit
              ? 'Belum ada estimasi. Mulai dari template kanopi, railing, konstruksi baja, atau grating.'
              : 'Belum ada estimasi.'}
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-divider overflow-hidden sm:hidden">
            {rows.map((r) => {
              const m = marginOf(r)
              return (
                <Link
                  key={r.id}
                  to="/estimasi/$id"
                  params={{ id: r.id }}
                  className="block px-4 py-3 hover:bg-subtle"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="truncate text-sm font-medium">{r.name}</span>
                    <span className="text-sm font-semibold tabular-nums">
                      {formatRupiah(r.sellingPrice)}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
                    {r.number} · {jobKindLabel[r.kind]}
                    {r.customerName ? ` · ${r.customerName}` : ''}
                  </div>
                  <div className="mt-1 text-xs text-faint">
                    HPP {formatRupiah(r.hpp)}
                    {m ? ` · margin ${percent.format(m.percent)}%` : ''}
                    {r.quotes ? ` · ${r.quotes} penawaran` : ''}
                  </div>
                </Link>
              )
            })}
          </Card>

          <Card className="hidden overflow-hidden sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      Estimasi
                    </th>
                    <th scope="col" className={th}>
                      Customer
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Berat
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      HPP
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Harga jual
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Margin
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const m = marginOf(r)
                    return (
                      <tr key={r.id} className="hover:bg-subtle">
                        <td className={td}>
                          <Link
                            to="/estimasi/$id"
                            params={{ id: r.id }}
                            className="font-medium text-foreground hover:text-accent-foreground"
                          >
                            {r.name}
                          </Link>
                          <div className="text-xs text-faint tabular-nums">
                            {r.number} · {jobKindLabel[r.kind]} · v{r.version} ·{' '}
                            {formatTimestampDate(r.updatedAt)}
                          </div>
                        </td>
                        <td className={cn(td, 'max-w-[220px] truncate')}>
                          {r.customerName ?? '—'}
                        </td>
                        <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                          {Number(r.totalWeight) > 0 ? `${formatQty(r.totalWeight)} kg` : '—'}
                        </td>
                        <td className={cn(td, 'text-right tabular-nums')}>{formatRupiah(r.hpp)}</td>
                        <td
                          className={cn(td, 'text-right font-medium text-foreground tabular-nums')}
                        >
                          {formatRupiah(r.sellingPrice)}
                        </td>
                        <td
                          className={cn(
                            td,
                            'text-right tabular-nums',
                            m && m.percent < 0 ? 'text-err' : '',
                          )}
                        >
                          {m ? `${percent.format(m.percent)}%` : '—'}
                        </td>
                        <td className={td}>
                          {r.quotes ? (
                            <Badge tone="ok">
                              {r.quotes > 1 ? `${r.quotes} penawaran` : 'Jadi penawaran'}
                            </Badge>
                          ) : (
                            <Badge>Draft</Badge>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  )
}

function exportRows(rows: Row[]) {
  return downloadXlsx(
    'Estimasi HPP.xlsx',
    [
      { header: 'Nomor', width: 14 },
      { header: 'Pekerjaan', width: 34 },
      { header: 'Jenis', width: 16 },
      { header: 'Customer', width: 28 },
      { header: 'Versi', width: 8, format: '0' },
      { header: 'Berat (kg)', width: 12, format: '#,##0.0' },
      { header: 'HPP', width: 16 },
      { header: 'Harga jual', width: 16 },
      { header: 'Margin', width: 16 },
      { header: 'Margin %', width: 10, format: '0.0' },
      { header: 'Penawaran', width: 10, format: '0' },
    ],
    rows.map((r) => {
      const m = marginOf(r)
      return [
        r.number,
        r.name,
        jobKindLabel[r.kind],
        r.customerName,
        r.version,
        Number(r.totalWeight),
        Number(r.hpp),
        Number(r.sellingPrice),
        m ? Number(m.margin) : null,
        m ? Math.round(m.percent * 10) / 10 : null,
        r.quotes,
      ]
    }),
  )
}
