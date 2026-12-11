import {
  type Cell,
  detectLayout,
  guessCategoryName,
  otherCategoryName,
  type ParsedSheet,
  parseCashSheet,
  type SheetLayout,
} from '@fabrikasi/core/cashbook'
import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { type CashImportInput, maxImportRows } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Download, FileSpreadsheet, RotateCcw, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { cashAccountsQuery, cashCategoriesQuery, cashImportsQuery, shortDate } from '@/lib/cash'
import { downloadXlsx, readFirstSheet } from '@/lib/excel'
import { requireCan } from '@/lib/me'
import { formatDate, formatTimestamp } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/kas/impor')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'cash.edit'),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(cashAccountsQuery),
      queryClient.ensureQueryData(cashCategoriesQuery),
      queryClient.ensureQueryData(cashImportsQuery),
    ]),
  component: ImportPage,
})

type Loaded = { fileName: string; rows: Cell[][]; layout: SheetLayout }

const th =
  'border-b border-divider px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-3 py-2 align-top first:pl-5 last:pr-5'

function downloadTemplate() {
  return downloadXlsx(
    'Template impor kas.xlsx',
    [
      { header: 'Tanggal', width: 14 },
      { header: 'Keterangan', width: 40 },
      { header: 'Masuk', width: 16 },
      { header: 'Keluar', width: 16 },
      { header: 'Kategori', width: 22 },
    ],
    [
      [
        new Date(Date.UTC(2026, 0, 5)),
        'DP pagar BRC PT Sinar',
        15000000,
        null,
        'Pembayaran pelanggan',
      ],
      [new Date(Date.UTC(2026, 0, 6)), 'Besi hollow 40x40 20 batang', null, 2400000, 'Material'],
      [new Date(Date.UTC(2026, 0, 6)), 'Bensin pickup', null, 150000, ''],
    ],
  )
}

function ImportPage() {
  const { data: accounts } = useSuspenseQuery(cashAccountsQuery)
  const { data: categories } = useSuspenseQuery(cashCategoriesQuery)
  const active = accounts.filter((a) => !a.archived)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [accountId, setAccountId] = useState(active[0]?.id ?? '')
  const [swap, setSwap] = useState(false)
  const [useOpening, setUseOpening] = useState(true)

  const parsed: ParsedSheet | null = useMemo(
    () => (loaded ? parseCashSheet(loaded.rows, loaded.layout, { swap }) : null),
    [loaded, swap],
  )

  // The category each row will get, as the server will decide it.
  const categoryOf = useMemo(() => {
    const names = new Map(categories.map((c) => [`${c.direction}:${c.name.toLowerCase()}`, c.name]))
    return (row: ParsedSheet['rows'][number]) =>
      (row.category && names.get(`${row.direction}:${row.category.toLowerCase()}`)) ||
      (() => {
        const guess = guessCategoryName(row.description, row.direction)
        return guess ? names.get(`${row.direction}:${guess.toLowerCase()}`) : undefined
      })() ||
      otherCategoryName
  }, [categories])

  async function pick(file: File) {
    setReadError(null)
    setLoaded(null)
    setSwap(false)
    setReading(true)
    try {
      const rows = await readFirstSheet(file)
      const layout = detectLayout(rows)
      if (!layout) {
        setReadError(
          'Kolom Tanggal dan Masuk/Keluar (atau Debit/Kredit) tidak ditemukan. Pakai template di bawah.',
        )
      } else setLoaded({ fileName: file.name, rows, layout })
    } catch {
      setReadError('File tidak bisa dibaca. Pastikan formatnya .xlsx (Excel 2007 ke atas).')
    } finally {
      setReading(false)
    }
  }

  const submit = useMutation({
    mutationFn: async (json: CashImportInput) =>
      (await ok(client.api.cash.imports.$post({ json }))).json(),
    onSuccess: async (_result, json) => {
      await queryClient.invalidateQueries({ queryKey: ['cash'] })
      const first = [...json.rows].sort((a, b) => a.date.localeCompare(b.date))[0]
      await navigate({
        to: '/kas',
        search: { akun: json.accountId, periode: first?.date.slice(0, 7) },
      })
    },
  })

  const rows = parsed?.rows ?? []
  const tooMany = rows.length > maxImportRows
  const dates = rows.map((r) => r.date).sort()
  const total = (direction: 'in' | 'out') =>
    sumDecimals(rows.filter((r) => r.direction === direction).map((r) => r.amount))

  return (
    <>
      <Breadcrumb items={[{ label: 'Kas', to: '/kas' }, { label: 'Impor Excel' }]} />
      <PageHeader
        title="Impor transaksi dari Excel"
        description="Pindahkan buku kas lama atau mutasi rekening sekaligus. Bisa dibatalkan per impor."
      />

      <Card className="mb-5 grid gap-4 p-5">
        <input
          ref={input}
          type="file"
          hidden
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void pick(file)
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={reading} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" />
            {reading ? 'Membaca…' : loaded ? 'Pilih file lain' : 'Pilih file Excel'}
          </Button>
          {loaded ? (
            <span className="flex min-w-0 items-center gap-1.5 text-sm">
              <FileSpreadsheet className="size-4 flex-none text-ok" aria-hidden="true" />
              <span className="truncate font-medium">{loaded.fileName}</span>
            </span>
          ) : (
            <Button variant="ghost" onClick={() => void downloadTemplate()}>
              <Download aria-hidden="true" />
              Unduh template
            </Button>
          )}
        </div>
        <p className="text-[13px] text-faint">
          Kolom yang dibaca: <b>Tanggal</b>, <b>Keterangan</b>, <b>Masuk</b> dan <b>Keluar</b> (atau
          Kredit/Debit), dan <b>Kategori</b> kalau ada. Baris tanpa tanggal memakai tanggal di
          atasnya. Kategori yang kosong ditebak dari keterangan.
        </p>
        {readError ? (
          <p role="alert" className="rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
            {readError}
          </p>
        ) : null}
      </Card>

      {loaded && parsed ? (
        <Card className="mb-5 overflow-hidden">
          <CardHeader className="block">
            <CardTitle>
              {rows.length} transaksi siap diimpor
              {parsed.skipped.length > 0 ? `, ${parsed.skipped.length} baris dilewati` : ''}
            </CardTitle>
            {dates.length > 0 ? (
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {formatDate(dates[0] ?? '')} – {formatDate(dates[dates.length - 1] ?? '')} · masuk{' '}
                <span className="text-ok tabular-nums">{formatRupiah(total('in'))}</span> · keluar{' '}
                <span className="tabular-nums">{formatRupiah(total('out'))}</span>
              </p>
            ) : null}
          </CardHeader>

          <div className="grid gap-4 border-b border-divider p-5 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="import-account">Masukkan ke akun</Label>
              <Select
                id="import-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
            {loaded.layout.ambiguous ? (
              <div className="grid content-start gap-1.5 text-sm">
                <span className="text-[13px] font-medium text-muted-foreground">
                  Kolom Debit/Kredit
                </span>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-primary"
                    checked={swap}
                    onChange={(e) => setSwap(e.target.checked)}
                  />
                  <span>
                    Debit = uang masuk, Kredit = uang keluar
                    <span className="block text-[13px] text-faint">
                      Bawaan: Kredit dibaca sebagai uang masuk, seperti buku kas lama IJT. Centang
                      kalau di file ini sebaliknya, lalu cek contoh di bawah.
                    </span>
                  </span>
                </label>
              </div>
            ) : null}
            {parsed.openingBalance ? (
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={useOpening}
                  onChange={(e) => setUseOpening(e.target.checked)}
                />
                <span>
                  Jadikan baris {parsed.openingBalance.line} "{parsed.openingBalance.description}"{' '}
                  <b className="tabular-nums">{formatRupiah(parsed.openingBalance.amount)}</b>{' '}
                  sebagai saldo awal akun ini
                </span>
              </label>
            ) : null}
          </div>

          {rows.length > 0 ? (
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr>
                    <th scope="col" className={th}>
                      Baris
                    </th>
                    <th scope="col" className={th}>
                      Tanggal
                    </th>
                    <th scope="col" className={th}>
                      Keterangan
                    </th>
                    <th scope="col" className={th}>
                      Kategori
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Masuk
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Keluar
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 100).map((r) => (
                    <tr key={r.line}>
                      <td className={cn(td, 'text-faint tabular-nums')}>{r.line}</td>
                      <td className={cn(td, 'whitespace-nowrap tabular-nums')}>
                        {shortDate(r.date)} {r.date.slice(0, 4)}
                      </td>
                      <td className={cn(td, 'max-w-[320px] truncate')}>{r.description}</td>
                      <td className={cn(td, 'whitespace-nowrap text-muted-foreground')}>
                        {categoryOf(r)}
                      </td>
                      <td className={cn(td, 'text-right whitespace-nowrap text-ok tabular-nums')}>
                        {r.direction === 'in' ? formatRupiah(r.amount) : ''}
                      </td>
                      <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                        {r.direction === 'out' ? formatRupiah(r.amount) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > 100 ? (
                <p className="px-5 py-3 text-[13px] text-faint">
                  Menampilkan 100 dari {rows.length} baris.
                </p>
              ) : null}
            </div>
          ) : null}

          {parsed.skipped.length > 0 ? (
            <details className="border-t border-divider px-5 py-3 text-[13px]">
              <summary className="cursor-pointer font-medium text-muted-foreground">
                Baris yang dilewati ({parsed.skipped.length})
              </summary>
              <ul className="mt-2 grid gap-0.5 text-faint">
                {parsed.skipped.slice(0, 50).map((s) => (
                  <li key={s.line}>
                    Baris {s.line}: {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-divider bg-subtle/60 px-5 py-3">
            {submit.error || tooMany ? (
              <p role="alert" className="mr-auto text-sm text-err">
                {tooMany
                  ? `Maksimal ${maxImportRows} baris sekali impor. Pecah filenya per tahun atau per bulan.`
                  : submit.error?.message}
              </p>
            ) : null}
            <Button onClick={() => setLoaded(null)}>Batal</Button>
            <Button
              variant="primary"
              disabled={submit.isPending || rows.length === 0 || tooMany || !accountId}
              onClick={() =>
                submit.mutate({
                  accountId,
                  fileName: loaded.fileName,
                  openingBalance:
                    useOpening && parsed.openingBalance ? parsed.openingBalance.amount : null,
                  rows: rows.map(({ line: _line, ...r }) => r),
                })
              }
            >
              {submit.isPending ? 'Mengimpor…' : `Impor ${rows.length} transaksi`}
            </Button>
          </div>
        </Card>
      ) : null}

      <ImportHistory />
    </>
  )
}

function ImportHistory() {
  const { data: imports } = useSuspenseQuery(cashImportsQuery)
  const queryClient = useQueryClient()
  const undo = useMutation({
    mutationFn: async (id: string) =>
      (await ok(client.api.cash.imports[':id'].$delete({ param: { id } }))).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cash'] }),
  })
  if (imports.length === 0) return null
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Riwayat impor</CardTitle>
      </CardHeader>
      {undo.error ? (
        <p role="alert" className="px-5 pt-3 text-sm text-err">
          {undo.error.message}
        </p>
      ) : null}
      <ul className="divide-y divide-divider">
        {imports.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <FileSpreadsheet className="size-4 flex-none text-faint" aria-hidden="true" />
            <div className="min-w-0 flex-1 basis-56">
              <div className="truncate text-sm font-medium">{i.fileName}</div>
              <div className="truncate text-[13px] text-muted-foreground">
                {i.rowCount} transaksi ke {i.accountName} · {i.createdByName ?? '—'} ·{' '}
                {formatTimestamp(i.createdAt)}
              </div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={undo.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    `Batalkan impor ${i.fileName}? ${i.rowCount} transaksinya akan dihapus, termasuk yang sudah diubah.`,
                  )
                )
                  undo.mutate(i.id)
              }}
            >
              <RotateCcw aria-hidden="true" />
              Batalkan impor
            </Button>
          </li>
        ))}
      </ul>
      <p className="border-t border-divider px-5 py-3 text-[13px] text-faint">
        <Link to="/kas" className="font-medium text-accent-foreground hover:underline">
          Kembali ke buku kas
        </Link>
      </p>
    </Card>
  )
}
