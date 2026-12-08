import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FileSpreadsheet, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { HandoverTabs } from '@/components/handover-tabs'
import { PageHeader } from '@/components/page-header'
import { PlanNotice } from '@/components/plan-notice'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { downloadXlsx } from '@/lib/excel'
import { type DeliveryList, deliveriesQuery, deliveryStatusMeta } from '@/lib/handovers'
import { useCan, useFeature } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/surat-jalan/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(deliveriesQuery()),
  component: DeliveriesPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 text-muted-foreground first:pl-5 last:pr-5'

type Row = DeliveryList[number]

function DeliveriesPage() {
  const { data } = useSuspenseQuery(deliveriesQuery())
  const can = useCan()
  const handovers = useFeature('handovers')
  const canEdit = can('documents.edit') && handovers
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const rows = needle
    ? data.filter((r) =>
        [r.number, r.customerName, r.project.number, r.project.name, r.vehicle ?? ''].some((v) =>
          v.toLowerCase().includes(needle),
        ),
      )
    : data

  return (
    <>
      <PageHeader
        title="Surat jalan & BAST"
        description="Bukti barang dikirim dan pekerjaan diserahterimakan ke customer."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportRows(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              {handovers ? null : <PlanNotice feature="handovers" />}
              Export Excel
            </Button>
            {canEdit ? (
              <Link to="/surat-jalan/baru" className={buttonVariants({ variant: 'primary' })}>
                <Plus aria-hidden="true" />
                Buat surat jalan
              </Link>
            ) : null}
          </>
        }
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <HandoverTabs />
        <div className="relative mb-4 w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari surat jalan"
            placeholder="Cari nomor, customer, proyek"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          {needle
            ? 'Tidak ada surat jalan yang cocok.'
            : canEdit
              ? 'Belum ada surat jalan. Buat dari halaman proyek saat barang siap dikirim.'
              : 'Belum ada surat jalan.'}
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-divider overflow-hidden sm:hidden">
            {rows.map((r) => {
              const meta = deliveryStatusMeta(r.status)
              return (
                <Link
                  key={r.id}
                  to="/surat-jalan/$id"
                  params={{ id: r.id }}
                  className="block px-4 py-3 hover:bg-subtle"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="truncate text-sm font-medium">{r.customerName}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
                    {r.number} · {r.project.name}
                  </div>
                  <div className="mt-1 text-xs text-faint">
                    {formatDate(r.date)} · {r.itemCount} barang
                  </div>
                </Link>
              )
            })}
          </Card>

          <Card className="hidden overflow-hidden sm:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      Surat jalan
                    </th>
                    <th scope="col" className={th}>
                      Proyek
                    </th>
                    <th scope="col" className={th}>
                      Tanggal
                    </th>
                    <th scope="col" className={th}>
                      Diterima
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const meta = deliveryStatusMeta(r.status)
                    return (
                      <tr key={r.id} className="hover:bg-subtle">
                        <td className={td}>
                          <Link
                            to="/surat-jalan/$id"
                            params={{ id: r.id }}
                            className="font-medium text-foreground tabular-nums hover:text-accent-foreground"
                          >
                            {r.number}
                          </Link>
                          <div className="max-w-[280px] truncate text-xs text-faint">
                            {r.customerName} · {r.itemCount} barang
                          </div>
                        </td>
                        <td className={td}>
                          <Link
                            to="/proyek/$id"
                            params={{ id: r.project.id }}
                            className="tabular-nums hover:text-accent-foreground"
                          >
                            {r.project.number}
                          </Link>
                          <div className="max-w-[260px] truncate text-xs text-faint">
                            {r.project.name}
                          </div>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap')}>{formatDate(r.date)}</td>
                        <td className={td}>
                          {r.receivedDate ? (
                            <>
                              <div className="whitespace-nowrap">{formatDate(r.receivedDate)}</div>
                              <div className="text-xs text-faint">{r.receivedBy}</div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className={td}>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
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
  const date = (value: string | null) => (value ? new Date(`${value}T00:00:00Z`) : null)
  return downloadXlsx(
    'Surat jalan.xlsx',
    [
      { header: 'Nomor', width: 22 },
      { header: 'Tanggal', width: 12 },
      { header: 'Customer', width: 30 },
      { header: 'Proyek', width: 16 },
      { header: 'Nama proyek', width: 32 },
      { header: 'Alamat kirim', width: 36 },
      { header: 'Kendaraan', width: 22 },
      { header: 'Jumlah barang', width: 10, format: '0' },
      { header: 'Diterima oleh', width: 20 },
      { header: 'Tanggal terima', width: 12 },
      { header: 'Status', width: 12 },
    ],
    rows.map((r) => [
      r.number,
      date(r.date),
      r.customerName,
      r.project.number,
      r.project.name,
      r.shipTo,
      r.vehicle,
      r.itemCount,
      r.receivedBy,
      date(r.receivedDate),
      deliveryStatusMeta(r.status).label,
    ]),
  )
}
