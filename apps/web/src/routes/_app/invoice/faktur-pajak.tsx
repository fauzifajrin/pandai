import {
  type CoretaxItemKind,
  coretaxItemKindLabel,
  coretaxItemKinds,
  formatTaxMonth,
} from '@fabrikasi/core/coretax'
import { daysOverdue } from '@fabrikasi/core/invoicing'
import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Download, FileCheck2 } from 'lucide-react'
import { useState } from 'react'
import { InvoiceTabs } from '@/components/invoice-tabs'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { useCan } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { type TaxPeriod, type TaxRow, taxInvoicesQuery } from '@/lib/tax-invoices'
import { cn } from '@/lib/utils'

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/

export const Route = createFileRoute('/_app/invoice/faktur-pajak')({
  validateSearch: (search: Record<string, unknown>): { month?: string } =>
    typeof search.month === 'string' && monthPattern.test(search.month)
      ? { month: search.month }
      : {},
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(taxInvoicesQuery(deps.month)),
  component: TaxInvoicesRoute,
})

/** A fresh page per masa pajak, so its ready faktur start out selected. */
function TaxInvoicesRoute() {
  const { month } = Route.useSearch()
  return <TaxInvoicesPage key={month ?? 'current'} />
}

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

const statusMeta = {
  ready: { label: 'Siap diekspor', tone: 'info' },
  incomplete: { label: 'Perlu dilengkapi', tone: 'warn' },
  exported: { label: 'Sudah diekspor', tone: 'neutral' },
  done: { label: 'Ada NSFP', tone: 'ok' },
  cancelled: { label: 'Invoice batal: batalkan faktur di Coretax', tone: 'err' },
} as const

/** The twelve months up to this one, newest first. */
function recentMonths(today: string) {
  const [y, m] = today.split('-').map(Number) as [number, number]
  return Array.from({ length: 12 }, (_, i) => {
    const total = y * 12 + (m - 1) - i
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
  })
}

function TaxInvoicesPage() {
  const { month } = Route.useSearch()
  const { data } = useSuspenseQuery(taxInvoicesQuery(month))
  const navigate = useNavigate({ from: Route.fullPath })
  const queryClient = useQueryClient()
  const can = useCan()
  const canEdit = can('invoices.edit')
  const exportable = data.rows.filter((r) => r.issues.length === 0 && r.status !== 'cancelled')
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(exportable.filter((r) => r.status === 'ready').map((r) => r.id)),
  )
  const [editing, setEditing] = useState<string | null>(null)
  const selected = data.rows.filter((r) => picked.has(r.id))
  const blocked = data.seller.issues.length > 0 || !!data.exportBlocked

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tax-invoices'] })
  const download = useMutation({
    mutationFn: async (ids: string[]) => {
      const res = await ok(client.api['tax-invoices'].export.$post({ json: { ids } }))
      const name =
        res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ??
        `faktur-keluaran-${data.month}.xml`
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      URL.revokeObjectURL(url)
    },
    onSuccess: refresh,
  })

  const daysLeft = -daysOverdue(data.deadline, data.today)
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allPicked = exportable.length > 0 && exportable.every((r) => picked.has(r.id))

  return (
    <>
      <PageHeader
        title="Invoice & piutang"
        description="Faktur pajak keluaran per masa pajak: unduh file impor Coretax, lalu catat nomor fakturnya (NSFP)."
        actions={
          <Select
            aria-label="Masa pajak"
            className="w-auto"
            value={data.month}
            onChange={(e) => void navigate({ search: { month: e.target.value } })}
          >
            {recentMonths(data.today).map((m) => (
              <option key={m} value={m}>
                Masa {formatTaxMonth(m)}
              </option>
            ))}
          </Select>
        }
      />
      <InvoiceTabs />

      {data.seller.issues.length > 0 ? (
        <p className="mb-4 rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn">
          {data.seller.issues.join('. ')}.{' '}
          {can('settings.edit') ? (
            <Link to="/pengaturan" className="font-semibold underline underline-offset-2">
              Buka Pengaturan
            </Link>
          ) : null}
        </p>
      ) : null}
      {data.exportBlocked ? (
        <p className="mb-4 rounded-lg bg-info-bg px-4 py-3 text-sm text-info">
          {data.exportBlocked} Nomor faktur tetap bisa dicatat di setiap invoice.{' '}
          {can('billing.manage') ? (
            <Link to="/pengaturan/langganan" className="font-semibold underline underline-offset-2">
              Lihat paket
            </Link>
          ) : null}
        </p>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="DPP nilai lain" value={formatRupiah(data.totals.taxBase)} />
        <Stat label="PPN keluaran" value={formatRupiah(data.totals.tax)} />
        <Stat
          label="Belum ada NSFP"
          value={`${data.totals.withoutNumber} dari ${data.totals.live}`}
          tone={data.totals.withoutNumber > 0 ? 'warn' : undefined}
        />
        <Stat
          label="Batas unggah"
          value={formatDate(data.deadline)}
          hint={
            data.totals.withoutNumber === 0
              ? 'Semua sudah ada NSFP'
              : daysLeft < 0
                ? `Lewat ${-daysLeft} hari`
                : daysLeft === 0
                  ? 'Hari ini'
                  : `${daysLeft} hari lagi`
          }
          tone={data.totals.withoutNumber > 0 && daysLeft <= 5 ? 'err' : undefined}
        />
      </div>

      <Card className="overflow-hidden">
        {data.rows.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-muted-foreground">
            Tidak ada invoice ber-PPN di masa {formatTaxMonth(data.month)}.
            {data.drafts > 0 ? ` ${data.drafts} invoice masih draf.` : ''}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={cn(th, 'w-10')}>
                      <input
                        type="checkbox"
                        aria-label="Pilih semua yang bisa diekspor"
                        className="size-4 accent-primary"
                        checked={allPicked}
                        disabled={exportable.length === 0}
                        onChange={() =>
                          setPicked(allPicked ? new Set() : new Set(exportable.map((r) => r.id)))
                        }
                      />
                    </th>
                    <th scope="col" className={th}>
                      Invoice
                    </th>
                    <th scope="col" className={th}>
                      Pembeli
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      DPP nilai lain
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      PPN
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <FakturRow
                      key={r.id}
                      row={r}
                      picked={picked.has(r.id)}
                      onPick={() => toggle(r.id)}
                      canEdit={canEdit}
                      editing={editing === r.id}
                      onEdit={(open) => setEditing(open ? r.id : null)}
                      onSaved={refresh}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <p className="text-[13px] text-muted-foreground">
                {selected.length > 0
                  ? `${selected.length} faktur dipilih · PPN ${formatRupiah(sumDecimals(selected.map((r) => r.tax)))}`
                  : 'Pilih invoice yang akan diunggah ke Coretax.'}
                {data.drafts > 0 ? ` ${data.drafts} invoice draf tidak ikut.` : ''}
              </p>
              {canEdit ? (
                <Button
                  variant="primary"
                  disabled={blocked || selected.length === 0 || download.isPending}
                  onClick={() => download.mutate(selected.map((r) => r.id))}
                >
                  <Download aria-hidden="true" />
                  {download.isPending ? 'Menyiapkan…' : 'Unduh XML Coretax'}
                </Button>
              ) : null}
            </div>
            {download.error ? (
              <p role="alert" className="px-5 pb-4 text-sm text-err">
                {download.error.message}
              </p>
            ) : null}
          </>
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="block">
            <CardTitle>Cara unggah ke Coretax</CardTitle>
          </CardHeader>
          <ol className="grid list-decimal gap-1.5 py-4 pr-5 pl-10 text-sm text-muted-foreground">
            <li>Pilih invoice di atas, lalu klik Unduh XML Coretax.</li>
            <li>
              Di Coretax buka e-Faktur → Pajak Keluaran → Impor Data, lalu pilih file XML tadi.
            </li>
            <li>
              Periksa draf faktur, lalu unggah dan tandatangani. NSFP terbit setelah disetujui.
            </li>
            <li>
              Catat NSFP di baris invoice-nya (Isi NSFP). Batas unggah tanggal 20 bulan berikutnya.
            </li>
          </ol>
        </Card>
        {can('settings.edit') ? <CoretaxSettingsCard period={data} /> : null}
      </div>
    </>
  )
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: string
  hint?: string
  tone?: 'warn' | 'err'
}) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div
        className={cn(
          'mt-1 text-lg font-semibold tabular-nums',
          tone === 'warn' && 'text-warn',
          tone === 'err' && 'text-err',
        )}
      >
        {value}
      </div>
      {hint ? <div className="text-[13px] text-faint">{hint}</div> : null}
    </Card>
  )
}

const idLabel = { npwp: 'NPWP', nik: 'NIK', passport: 'Paspor', other: 'ID' } as const

function FakturRow({
  row,
  picked,
  onPick,
  canEdit,
  editing,
  onEdit,
  onSaved,
}: {
  row: TaxRow
  picked: boolean
  onPick: () => void
  canEdit: boolean
  editing: boolean
  onEdit: (open: boolean) => void
  onSaved: () => Promise<unknown>
}) {
  const meta = statusMeta[row.status]
  return (
    <>
      <tr className={cn(picked && 'bg-accent/30')}>
        <td className={td}>
          <input
            type="checkbox"
            aria-label={`Pilih ${row.number}`}
            className="mt-0.5 size-4 accent-primary"
            checked={picked}
            disabled={row.issues.length > 0 || row.status === 'cancelled'}
            onChange={onPick}
          />
        </td>
        <td className={td}>
          <Link
            to="/invoice/$id"
            params={{ id: row.id }}
            className="font-medium text-foreground hover:underline"
          >
            {row.number}
          </Link>
          <div className="text-[13px] text-muted-foreground">{formatDate(row.date)}</div>
        </td>
        <td className={td}>
          <div className="text-foreground">{row.customerName}</div>
          <div className="text-[13px] text-muted-foreground tabular-nums">
            {row.taxId ? `${idLabel[row.taxIdKind]} ${row.taxId}` : 'Tanpa NPWP/NIK'}
          </div>
        </td>
        <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
          {formatRupiah(row.taxBase)}
        </td>
        <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
          {formatRupiah(row.tax)}
        </td>
        <td className={td}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {canEdit && !editing && row.status !== 'cancelled' ? (
              <button
                type="button"
                className="cursor-pointer text-[13px] font-medium text-primary hover:underline"
                onClick={() => onEdit(true)}
              >
                {row.taxInvoiceNumber ? 'Ubah NSFP' : 'Isi NSFP'}
              </button>
            ) : null}
          </div>
          {row.taxInvoiceNumber ? (
            <div className="mt-1 flex items-center gap-1 text-[13px] text-muted-foreground tabular-nums">
              <FileCheck2 className="size-3.5 text-ok" aria-hidden="true" />
              {row.taxInvoiceNumber}
            </div>
          ) : row.taxExportedAt ? (
            <div className="mt-1 text-[13px] text-faint">
              Diekspor {formatDate(row.taxExportedAt.slice(0, 10))}
            </div>
          ) : null}
          {row.status === 'cancelled' ? (
            <div className="mt-1 text-[13px] text-muted-foreground">
              Setelah fakturnya dibatalkan di Coretax, kosongkan NSFP di halaman invoice.
            </div>
          ) : null}
          {row.issues.length > 0 ? (
            <ul className="mt-1 text-[13px] text-warn">
              {row.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
              <li>
                <Link to="/pelanggan" className="font-medium underline underline-offset-2">
                  Lengkapi di data pelanggan
                </Link>
              </li>
            </ul>
          ) : null}
        </td>
      </tr>
      {editing ? (
        <tr>
          <td colSpan={6} className="border-b border-divider bg-subtle/60 px-5 py-3">
            <NsfpForm row={row} onClose={() => onEdit(false)} onSaved={onSaved} />
          </td>
        </tr>
      ) : null}
    </>
  )
}

function NsfpForm({
  row,
  onClose,
  onSaved,
}: {
  row: TaxRow
  onClose: () => void
  onSaved: () => Promise<unknown>
}) {
  const [number, setNumber] = useState(row.taxInvoiceNumber ?? '')
  const [date, setDate] = useState(row.date)
  const save = useMutation({
    mutationFn: async () =>
      ok(
        client.api.invoices[':id']['tax-invoice'].$put({
          param: { id: row.id },
          json: { taxInvoiceNumber: number.trim() || null, taxInvoiceDate: date || null },
        }),
      ),
    onSuccess: async () => {
      await onSaved()
      onClose()
    },
  })
  const id = (field: string) => `nsfp-${row.id}-${field}`
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <div className="grid min-w-0 flex-1 basis-56 gap-1.5">
        <Label htmlFor={id('number')}>NSFP untuk {row.number}</Label>
        <Input
          id={id('number')}
          autoFocus
          inputMode="numeric"
          placeholder="Nomor dari Coretax"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id('date')}>Tanggal faktur</Label>
        <Input id={id('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onClose}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          Simpan
        </Button>
      </div>
      {save.error ? <p className="basis-full text-[13px] text-err">{save.error.message}</p> : null}
    </form>
  )
}

function CoretaxSettingsCard({ period }: { period: TaxPeriod }) {
  const queryClient = useQueryClient()
  const [nitku, setNitku] = useState(period.seller.nitku)
  const [itemKind, setItemKind] = useState<CoretaxItemKind>(period.seller.itemKind)
  const save = useMutation({
    mutationFn: async () =>
      ok(client.api['tax-invoices'].settings.$put({ json: { nitku, itemKind } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tax-invoices'] }),
  })
  const dirty = nitku !== period.seller.nitku || itemKind !== period.seller.itemKind
  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Data penjual di faktur</CardTitle>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          NPWP diambil dari Pengaturan → Profil perusahaan.
        </p>
      </CardHeader>
      <form
        className="grid gap-4 p-5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <div className="grid content-start gap-1.5">
          <Label htmlFor="coretax-nitku">NITKU</Label>
          <Input
            id="coretax-nitku"
            inputMode="numeric"
            placeholder="Kosong = kantor pusat"
            value={nitku}
            onChange={(e) => setNitku(e.target.value)}
          />
          <p className="text-[13px] text-faint">Isi 6 atau 22 digit kalau faktur atas cabang.</p>
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="coretax-kind">Jenis penyerahan</Label>
          <Select
            id="coretax-kind"
            value={itemKind}
            onChange={(e) => setItemKind(e.target.value as CoretaxItemKind)}
          >
            {coretaxItemKinds.map((k) => (
              <option key={k} value={k}>
                {coretaxItemKindLabel[k]}
              </option>
            ))}
          </Select>
        </div>
        {save.error ? (
          <p role="alert" className="text-sm text-err sm:col-span-2">
            {save.error.message}
          </p>
        ) : null}
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" variant="primary" disabled={!dirty || save.isPending}>
            Simpan
          </Button>
        </div>
      </form>
    </Card>
  )
}
