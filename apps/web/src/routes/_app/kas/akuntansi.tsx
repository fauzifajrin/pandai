import { journalSourceLabel, ledgerAccounts } from '@fabrikasi/core/ledger'
import { formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type { LedgerSetupInput } from '@fabrikasi/core/schemas'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { AlertTriangle, FileSpreadsheet, FileText } from 'lucide-react'
import { useState } from 'react'
import { CashTabs } from '@/components/cash-tabs'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { type Journal, journalQuery, type LedgerSetup, ledgerSetupQuery } from '@/lib/accounting'
import { client, ok } from '@/lib/api'
import { downloadCsv, downloadSheets } from '@/lib/excel'
import { requireCan, useCan } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const monthRange = (y: number, m: number) => ({
  from: `${y}-${pad(m)}-01`,
  to: `${y}-${pad(m)}-${pad(lastDay(y, m))}`,
})

function presets(today: string) {
  const [y = 2026, m = 1] = today.split('-').map(Number)
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 }
  return [
    { label: 'Bulan lalu', ...monthRange(prev.y, prev.m) },
    { label: 'Bulan ini', ...monthRange(y, m) },
    { label: 'Tahun ini', from: `${y}-01-01`, to: `${y}-12-31` },
    { label: 'Tahun lalu', from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
  ]
}

export const Route = createFileRoute('/_app/kas/akuntansi')({
  validateSearch: (search: Record<string, unknown>): { from?: string; to?: string } => ({
    ...(isDate(search.from) ? { from: search.from } : {}),
    ...(isDate(search.to) ? { to: search.to } : {}),
  }),
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'reports.view'),
  component: AccountingPage,
})

const th =
  'border-b border-divider px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-3 py-2.5 align-top first:pl-5 last:pr-5'
const num = 'text-right whitespace-nowrap tabular-nums'
// On phones a row stacks: the account on its own line, debit and credit side by side below it.
const stackRow = 'max-sm:grid max-sm:grid-cols-2'
const stackLead = 'max-sm:col-span-2 max-sm:border-0 max-sm:pb-0 max-sm:pr-5'

function AccountingPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const can = useCan()
  const today = todayIn()
  const choices = presets(today)
  const from = search.from ?? choices[0]?.from ?? today
  const to = search.to ?? choices[0]?.to ?? today
  const journal = useQuery(journalQuery(from, to))
  const setPeriod = (next: { from: string; to: string }) =>
    navigate({ to: '/kas/akuntansi', search: next, replace: true })

  return (
    <>
      <PageHeader
        title="Kas & bank"
        description="Ekspor jurnal penjualan, pembayaran dan kas untuk diimpor ke Jurnal, Accurate, Zahir, atau diserahkan ke akuntan."
      />
      <CashTabs />

      <Card className="mb-5">
        <div className="flex flex-wrap items-end gap-3 p-4">
          <div className="flex flex-wrap gap-2">
            {choices.map((p) => {
              const active = p.from === from && p.to === to
              return (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPeriod(p)}
                  className={cn(
                    'cursor-pointer rounded-full border px-3 py-1 text-[13px] font-medium',
                    active
                      ? 'border-primary bg-accent text-accent-foreground'
                      : 'border-input text-muted-foreground hover:text-foreground',
                  )}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
          <div className="flex items-end gap-2 sm:ml-auto">
            <div className="grid gap-1">
              <label htmlFor="period-from" className="text-[13px] text-muted-foreground">
                Dari
              </label>
              <Input
                id="period-from"
                type="date"
                value={from}
                onChange={(e) => isDate(e.target.value) && setPeriod({ from: e.target.value, to })}
              />
            </div>
            <div className="grid gap-1">
              <label htmlFor="period-to" className="text-[13px] text-muted-foreground">
                Sampai
              </label>
              <Input
                id="period-to"
                type="date"
                value={to}
                onChange={(e) => isDate(e.target.value) && setPeriod({ from, to: e.target.value })}
              />
            </div>
          </div>
        </div>
      </Card>

      {journal.error ? (
        <p role="alert" className="mb-5 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {journal.error.message}
        </p>
      ) : journal.data ? (
        <JournalView journal={journal.data} />
      ) : (
        <p className="mb-5 text-sm text-muted-foreground">Menyusun jurnal…</p>
      )}

      {can('cash.edit') ? <LedgerCodesCard /> : null}
    </>
  )
}

const n = (v: string) => Number(v)
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`)
const dmy = (iso: string) => iso.split('-').reverse().join('/')
const plain = (v: string) => (Number(v) % 1 === 0 ? String(Number(v)) : Number(v).toFixed(2))

function download(journal: Journal, kind: 'xlsx' | 'csv') {
  const name = `jurnal-${journal.from}_${journal.to}`
  const journalRows = journal.entries.flatMap((e) => e.lines.map((l) => ({ e, l })))
  if (kind === 'csv') {
    downloadCsv(
      `${name}.csv`,
      [
        'Tanggal',
        'No. bukti',
        'Keterangan',
        'Kode akun',
        'Nama akun',
        'Debit',
        'Kredit',
        'Proyek',
        'Kontak',
      ],
      journalRows.map(({ e, l }) => [
        dmy(e.date),
        e.ref,
        e.description,
        l.code,
        l.name,
        plain(l.debit),
        plain(l.credit),
        e.project ?? '',
        e.contact ?? '',
      ]),
    )
    return
  }
  return downloadSheets(`${name}.xlsx`, [
    {
      name: 'Jurnal',
      columns: [
        { header: 'Tanggal', width: 12 },
        { header: 'No. bukti', width: 24 },
        { header: 'Keterangan', width: 40 },
        { header: 'Kode akun', width: 12 },
        { header: 'Nama akun', width: 26 },
        { header: 'Debit', width: 16 },
        { header: 'Kredit', width: 16 },
        { header: 'Proyek', width: 30 },
        { header: 'Kontak', width: 26 },
        { header: 'Sumber', width: 12 },
      ],
      rows: journalRows.map(({ e, l }) => [
        asDate(e.date),
        e.ref,
        e.description,
        l.code,
        l.name,
        n(l.debit) || null,
        n(l.credit) || null,
        e.project,
        e.contact,
        journalSourceLabel[e.source],
      ]),
    },
    {
      name: 'Ringkasan akun',
      columns: [
        { header: 'Kode akun', width: 12 },
        { header: 'Nama akun', width: 30 },
        { header: 'Debit', width: 16 },
        { header: 'Kredit', width: 16 },
        { header: 'Debit − kredit', width: 16 },
      ],
      rows: journal.accounts.map((a) => [
        a.code,
        a.name,
        n(a.debit),
        n(a.credit),
        n(a.debit) - n(a.credit),
      ]),
    },
    {
      name: 'Penjualan',
      columns: [
        { header: 'No. invoice', width: 22 },
        { header: 'Tanggal', width: 12 },
        { header: 'Jatuh tempo', width: 12 },
        { header: 'Pelanggan', width: 28 },
        { header: 'NPWP', width: 22 },
        { header: 'Proyek', width: 28 },
        { header: 'Perihal', width: 32 },
        { header: 'Harga jual' },
        { header: 'DPP (faktur)' },
        { header: 'PPN' },
        { header: 'Total' },
        { header: 'Retensi' },
        { header: 'Tagihan' },
        { header: 'Sudah dibayar' },
        { header: 'No. faktur pajak', width: 22 },
      ],
      rows: journal.sales.map((s) => [
        s.number,
        asDate(s.issueDate),
        asDate(s.dueDate),
        s.customer,
        s.npwp,
        s.project,
        s.subject,
        n(s.sellingPrice),
        n(s.taxBase),
        n(s.tax),
        n(s.total),
        n(s.retention),
        n(s.amountDue),
        n(s.paidAmount),
        s.taxInvoiceNumber,
      ]),
    },
    {
      name: 'Penerimaan',
      columns: [
        { header: 'No. kwitansi', width: 22 },
        { header: 'Tanggal', width: 12 },
        { header: 'Invoice', width: 22 },
        { header: 'Pelanggan', width: 28 },
        { header: 'Proyek', width: 28 },
        { header: 'Diterima' },
        { header: 'PPh dipotong' },
        { header: 'Jenis PPh', width: 12 },
        { header: 'Masuk ke', width: 20 },
      ],
      rows: journal.receipts.map((r) => [
        r.receiptNumber,
        asDate(r.date),
        r.invoiceNumber,
        r.customer,
        r.project,
        n(r.amount),
        n(r.withholdingAmount) || null,
        r.withholdingKind === 'pph23'
          ? 'PPh 23'
          : r.withholdingKind === 'pph4_2'
            ? 'PPh 4(2)'
            : null,
        r.accountName,
      ]),
    },
    {
      name: 'Saldo awal kas',
      columns: [
        { header: 'Kode akun', width: 12 },
        { header: 'Akun', width: 26 },
        { header: 'Saldo awal' },
      ],
      rows: journal.openingBalances.map((o) => [o.code, o.name, n(o.amount)]),
    },
  ])
}

function JournalView({ journal }: { journal: Journal }) {
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const sales = journal.sales.reduce((s, i) => s + n(i.sellingPrice), 0)
  const vat = journal.sales.reduce((s, i) => s + n(i.tax), 0)
  const shown = all ? journal.entries : journal.entries.slice(0, 15)
  const empty = journal.entries.length === 0
  const stats = [
    { label: 'Entri jurnal', value: String(journal.entries.length) },
    { label: 'Total debit = kredit', value: formatRupiah(journal.totals.debit) },
    { label: 'Penjualan (sebelum PPN)', value: formatRupiah(String(sales)) },
    { label: 'PPN keluaran', value: formatRupiah(String(vat)) },
  ]
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="p-4">
            <div className="text-[13px] text-muted-foreground">{s.label}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{s.value}</div>
          </Card>
        ))}
      </div>

      {journal.warnings.length > 0 ? (
        <div
          role="status"
          className="mb-5 flex gap-3 rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn"
        >
          <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
          <ul className="grid gap-1">
            {journal.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={empty || busy}
          onClick={async () => {
            setBusy(true)
            try {
              await download(journal, 'xlsx')
            } finally {
              setBusy(false)
            }
          }}
        >
          <FileSpreadsheet aria-hidden="true" />
          {busy ? 'Menyiapkan…' : 'Unduh Excel'}
        </Button>
        <Button disabled={empty} onClick={() => download(journal, 'csv')}>
          <FileText aria-hidden="true" />
          Unduh jurnal CSV
        </Button>
        <p className="text-[13px] text-faint">
          Excel berisi jurnal, ringkasan per akun, penjualan, penerimaan dan saldo awal kas.
        </p>
      </div>

      {empty ? (
        <Card className="mb-5 px-5 py-10 text-center text-sm text-muted-foreground">
          Tidak ada invoice, pembayaran atau transaksi kas di periode ini.
        </Card>
      ) : (
        <div className="mb-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <Card className="overflow-hidden self-start">
            <CardHeader>
              <CardTitle>Ringkasan per akun</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className={stackRow}>
                    <th scope="col" className={cn(th, 'max-sm:hidden')}>
                      Akun
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Debit
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Kredit
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {journal.accounts.map((a) => (
                    <tr key={a.code} className={stackRow}>
                      <td className={cn(td, stackLead)}>
                        <span className="tabular-nums text-faint">{a.code}</span> {a.name}
                      </td>
                      <td className={cn(td, num)}>{n(a.debit) ? formatRupiah(a.debit) : '—'}</td>
                      <td className={cn(td, num)}>{n(a.credit) ? formatRupiah(a.credit) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className={cn(stackRow, 'font-semibold')}>
                    <td className={cn(td, stackLead, 'border-0')}>Total</td>
                    <td className={cn(td, num, 'border-0')}>
                      {formatRupiah(journal.totals.debit)}
                    </td>
                    <td className={cn(td, num, 'border-0')}>
                      {formatRupiah(journal.totals.credit)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden self-start">
            <CardHeader>
              <CardTitle>Jurnal</CardTitle>
            </CardHeader>
            <ul className="divide-y divide-divider border-t border-divider">
              {shown.map((e) => (
                <li key={`${e.source}-${e.ref}`} className="px-5 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-sm font-medium">{e.description}</span>
                    <span className="text-[13px] text-faint tabular-nums">
                      {formatDate(e.date)} · {e.ref}
                    </span>
                  </div>
                  {e.contact || e.project ? (
                    <div className="text-[13px] text-faint">
                      {[e.contact, e.project].filter(Boolean).join(' · ')}
                    </div>
                  ) : null}
                  <table className="mt-1.5 w-full text-[13px]">
                    <tbody>
                      {e.lines.map((l) => (
                        <tr key={`${l.code}-${l.debit}-${l.credit}`}>
                          <td className={cn('py-0.5', n(l.credit) ? 'pl-5' : '')}>
                            <span className="tabular-nums text-faint">{l.code}</span> {l.name}
                          </td>
                          <td className={cn('w-28 py-0.5 max-sm:hidden', num)}>
                            {n(l.debit) ? formatRupiah(l.debit) : ''}
                          </td>
                          <td className={cn('w-28 py-0.5 max-sm:hidden', num)}>
                            {n(l.credit) ? formatRupiah(l.credit) : ''}
                          </td>
                          {/* Phones get one amount column; the indent marks the credit side. */}
                          <td className={cn('py-0.5 pl-3 align-top sm:hidden', num)}>
                            {formatRupiah(n(l.debit) ? l.debit : l.credit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </li>
              ))}
            </ul>
            {journal.entries.length > shown.length ? (
              <div className="border-t border-divider p-3 text-center">
                <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
                  Tampilkan semua ({journal.entries.length})
                </Button>
              </div>
            ) : null}
          </Card>
        </div>
      )}
    </>
  )
}

type Codes = Record<string, string>

const initialCodes = (setup: LedgerSetup): Codes => ({
  ...Object.fromEntries(setup.fixed.map((f) => [`fixed:${f.key}`, f.code ?? ''])),
  ...Object.fromEntries(setup.cashAccounts.map((a) => [`account:${a.id}`, a.code ?? ''])),
  ...Object.fromEntries(setup.categories.map((c) => [`category:${c.id}`, c.code ?? ''])),
})

/** Account codes per fixed account, cash account and category, matched to the tenant's chart. */
function LedgerCodesCard() {
  const setup = useQuery(ledgerSetupQuery)
  const [open, setOpen] = useState(false)
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Kode akun</CardTitle>
        <Button size="sm" variant={open ? 'ghost' : 'default'} onClick={() => setOpen(!open)}>
          {open ? 'Tutup' : 'Atur kode akun'}
        </Button>
      </CardHeader>
      <p className="px-5 pb-4 text-[13px] text-muted-foreground">
        Samakan dengan bagan akun di software akuntansi kamu. Yang dikosongkan memakai kode bawaan
        (pola bagan akun standar Jurnal), terlihat sebagai contoh di kolomnya.
      </p>
      {open && setup.data ? (
        <LedgerCodesForm setup={setup.data} onDone={() => setOpen(false)} />
      ) : null}
    </Card>
  )
}

function LedgerCodesForm({ setup, onDone }: { setup: LedgerSetup; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [codes, setCodes] = useState<Codes>(() => initialCodes(setup))
  const save = useMutation({
    mutationFn: async (json: LedgerSetupInput) =>
      (await ok(client.api.accounting.accounts.$put({ json }))).json(),
    onSuccess: async (next) => {
      queryClient.setQueryData(ledgerSetupQuery.queryKey, next)
      await queryClient.invalidateQueries({ queryKey: ['accounting', 'journal'] })
      onDone()
    },
  })
  const field = (key: string, label: string, placeholder: string | null, hint?: string) => (
    <div key={key} className="grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-3 py-2">
      <label htmlFor={key} className="min-w-0 text-sm">
        {label}
        {hint ? <span className="block text-[13px] text-faint">{hint}</span> : null}
      </label>
      <Input
        id={key}
        className="tabular-nums"
        placeholder={placeholder ?? ''}
        value={codes[key] ?? ''}
        onChange={(e) => setCodes({ ...codes, [key]: e.target.value })}
      />
    </div>
  )
  const otherExpense = setup.fixed.find((f) => f.key === 'otherExpense')
  const otherIncome = setup.fixed.find((f) => f.key === 'otherIncome')
  const fallback = (direction: string) =>
    (direction === 'out' ? otherExpense : otherIncome)?.code ??
    ledgerAccounts[direction === 'out' ? 'otherExpense' : 'otherIncome'].code
  const groups = [
    {
      title: 'Akun tetap',
      rows: setup.fixed.map((f) => field(`fixed:${f.key}`, f.name, f.defaultCode, f.hint)),
    },
    {
      title: 'Kas & bank',
      rows: setup.cashAccounts.map((a) =>
        field(`account:${a.id}`, a.archived ? `${a.name} (diarsipkan)` : a.name, a.defaultCode),
      ),
    },
    {
      title: 'Kategori pemasukan',
      rows: setup.categories
        .filter((c) => c.direction === 'in')
        .map((c) => field(`category:${c.id}`, c.name, c.defaultCode ?? fallback('in'))),
    },
    {
      title: 'Kategori pengeluaran',
      rows: setup.categories
        .filter((c) => c.direction === 'out')
        .map((c) => field(`category:${c.id}`, c.name, c.defaultCode ?? fallback('out'))),
    },
  ]
  const pick = (prefix: string) =>
    Object.entries(codes)
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, code]) => ({ id: k.slice(prefix.length), code }))
  return (
    <form
      noValidate
      className="border-t border-divider p-5"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({
          fixed: Object.fromEntries(pick('fixed:').map((f) => [f.id, f.code])),
          cashAccounts: pick('account:'),
          categories: pick('category:'),
        })
      }}
    >
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        {groups.map((g) => (
          <fieldset key={g.title} className="min-w-0">
            <legend className="mb-1 text-[13px] font-semibold">{g.title}</legend>
            <div className="divide-y divide-divider">{g.rows}</div>
          </fieldset>
        ))}
      </div>
      {save.error ? (
        <p role="alert" className="mt-4 text-sm text-err">
          {save.error.message}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : 'Simpan kode akun'}
        </Button>
      </div>
    </form>
  )
}
