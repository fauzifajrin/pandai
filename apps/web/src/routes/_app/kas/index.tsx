import { projectCostTypeLabel } from '@fabrikasi/core/cashbook'
import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Paperclip,
  Plus,
  X,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { CashTabs } from '@/components/cash-tabs'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  type CashBook,
  cashAccountsQuery,
  cashBookQuery,
  cashCategoriesQuery,
  isMonth,
  monthLabel,
  shiftMonth,
  shortDate,
} from '@/lib/cash'
import { downloadXlsx } from '@/lib/excel'
import { useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

type Search = { akun?: string; bulan?: string; proyek?: string; kategori?: string; vendor?: string }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = (value: unknown) => (typeof value === 'string' && uuid.test(value) ? value : undefined)

/** The book's filters from the URL. Without a month: this month, or all time for a project or vendor. */
const bookQuery = (s: Search) => ({
  account: s.akun,
  month: s.bulan ?? (s.proyek || s.vendor ? undefined : todayIn().slice(0, 7)),
  project: s.proyek,
  category: s.kategori,
  vendor: s.vendor,
})

export const Route = createFileRoute('/_app/kas/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    akun: id(search.akun),
    bulan: isMonth(search.bulan) ? search.bulan : undefined,
    proyek: id(search.proyek),
    kategori: id(search.kategori),
    vendor: id(search.vendor),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    Promise.all([
      queryClient.ensureQueryData(cashAccountsQuery),
      queryClient.ensureQueryData(cashBookQuery(bookQuery(deps))),
    ]),
  component: CashPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function CashPage() {
  const can = useCan()
  return can('cash.view') ? <Ledger /> : <MyCosts />
}

function Ledger() {
  const search = Route.useSearch()
  const query = bookQuery(search)
  const { data: accounts } = useSuspenseQuery(cashAccountsQuery)
  const { data: book } = useSuspenseQuery(cashBookQuery(query))
  const { data: categories } = useQuery(cashCategoriesQuery)
  const can = useCan()
  const canEdit = can('cash.edit')
  const active = accounts.filter((a) => !a.archived)
  // Archived accounts are hidden below and left out of the dashboard total too.
  const totalBalance = sumDecimals(active.map((a) => a.balance ?? '0'))
  const single = search.akun ? accounts.find((a) => a.id === search.akun) : undefined
  const category = categories?.find((c) => c.id === search.kategori)
  const project = search.proyek ? book.rows.find((r) => r.project)?.project : undefined
  const vendor = search.vendor ? book.rows.find((r) => r.vendor)?.vendor : undefined

  return (
    <>
      <PageHeader
        title="Kas & bank"
        description={`Saldo semua akun ${formatRupiah(totalBalance)}`}
        actions={
          canEdit ? (
            <>
              <Button variant="ghost" onClick={() => void exportBook(book.rows, single?.name)}>
                <FileSpreadsheet aria-hidden="true" />
                Export
              </Button>
              <Link to="/kas/impor" className={buttonVariants({ variant: 'ghost' })}>
                <FileSpreadsheet aria-hidden="true" />
                Impor Excel
              </Link>
              <Link to="/kas/transfer" className={buttonVariants()}>
                <ArrowLeftRight aria-hidden="true" />
                Transfer
              </Link>
              <Link
                to="/kas/baru"
                search={{ akun: search.akun }}
                className={buttonVariants({ variant: 'primary' })}
              >
                <Plus aria-hidden="true" />
                Catat transaksi
              </Link>
            </>
          ) : (
            <Button variant="ghost" onClick={() => void exportBook(book.rows, single?.name)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
          )
        }
      />
      {canEdit ? <CashTabs /> : null}

      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        <AccountChip
          label="Semua akun"
          balance={totalBalance}
          selected={!search.akun}
          search={{ ...search, akun: undefined }}
        />
        {active.map((a) => (
          <AccountChip
            key={a.id}
            label={a.name}
            hint={a.kind === 'bank' ? (a.bankName ?? 'Bank') : 'Kas'}
            balance={a.balance}
            selected={search.akun === a.id}
            search={{ ...search, akun: a.id }}
          />
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {book.period ? (
          <div className="flex items-center gap-1">
            <Link
              to="/kas"
              search={{ ...search, bulan: shiftMonth(book.period.month, -1) }}
              aria-label="Bulan sebelumnya"
              className={buttonVariants({ variant: 'ghost', size: 'icon' })}
            >
              <ChevronLeft />
            </Link>
            <h2 className="min-w-36 text-center text-[15px] font-semibold">
              {monthLabel(book.period.month)}
            </h2>
            <Link
              to="/kas"
              search={{ ...search, bulan: shiftMonth(book.period.month, 1) }}
              aria-label="Bulan berikutnya"
              className={buttonVariants({ variant: 'ghost', size: 'icon' })}
            >
              <ChevronRight />
            </Link>
          </div>
        ) : (
          <h2 className="text-[15px] font-semibold">Semua waktu</h2>
        )}
        {search.proyek ? (
          <FilterChip search={{ ...search, proyek: undefined }}>
            Proyek {project ? `${project.number} · ${project.name}` : ''}
          </FilterChip>
        ) : null}
        {category ? (
          <FilterChip search={{ ...search, kategori: undefined }}>{category.name}</FilterChip>
        ) : null}
        {search.vendor ? (
          <FilterChip search={{ ...search, vendor: undefined }}>
            Vendor {vendor?.name ?? ''}
          </FilterChip>
        ) : null}
      </div>

      <Card className="mb-5 grid grid-cols-2 divide-divider sm:grid-cols-4 sm:divide-x">
        {book.summary.opening !== null ? (
          <Stat label={single ? 'Saldo awal' : 'Saldo awal semua akun'}>
            {formatRupiah(book.summary.opening)}
          </Stat>
        ) : null}
        <Stat label="Masuk" tone="ok">
          {formatRupiah(book.summary.totalIn)}
        </Stat>
        <Stat label="Keluar" tone="err">
          {formatRupiah(book.summary.totalOut)}
        </Stat>
        {book.summary.closing !== null ? (
          <Stat label="Saldo akhir">{formatRupiah(book.summary.closing)}</Stat>
        ) : (
          <Stat label="Selisih">
            {formatRupiah(sumDecimals([book.summary.totalIn, `-${book.summary.totalOut}`]))}
          </Stat>
        )}
      </Card>

      <Transactions
        rows={book.rows}
        showAccount={!search.akun}
        showBalance={book.rows.some((r) => r.balance !== null)}
        linkRows={canEdit}
        empty={
          book.period
            ? `Belum ada transaksi di ${monthLabel(book.period.month)}.`
            : 'Belum ada transaksi.'
        }
      />
    </>
  )
}

/** Field staff: the project costs they recorded. */
function MyCosts() {
  const search = Route.useSearch()
  const { data: book } = useSuspenseQuery(cashBookQuery(bookQuery(search)))
  const now = Date.now()
  return (
    <>
      <PageHeader
        title="Biaya proyek"
        description="Biaya yang kamu catat. Bisa diubah sampai 24 jam setelah dicatat."
        actions={
          <Link to="/kas/baru" className={buttonVariants({ variant: 'primary' })}>
            <Plus aria-hidden="true" />
            Catat biaya
          </Link>
        }
      />
      {book.period ? (
        <div className="mb-4 flex items-center gap-1">
          <Link
            to="/kas"
            search={{ bulan: shiftMonth(book.period.month, -1) }}
            aria-label="Bulan sebelumnya"
            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
          >
            <ChevronLeft />
          </Link>
          <h2 className="min-w-36 text-center text-[15px] font-semibold">
            {monthLabel(book.period.month)}
          </h2>
          <Link
            to="/kas"
            search={{ bulan: shiftMonth(book.period.month, 1) }}
            aria-label="Bulan berikutnya"
            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
          >
            <ChevronRight />
          </Link>
          <span className="ml-auto text-sm text-muted-foreground">
            Total{' '}
            <span className="font-semibold text-foreground tabular-nums">
              {formatRupiah(book.summary.totalOut)}
            </span>
          </span>
        </div>
      ) : null}
      <Transactions
        rows={book.rows}
        showAccount
        showBalance={false}
        linkRows={(r) => now - new Date(r.createdAt).getTime() < 24 * 3600_000}
        empty="Belum ada biaya yang kamu catat bulan ini."
      />
    </>
  )
}

function AccountChip({
  label,
  hint,
  balance,
  selected,
  search,
}: {
  label: string
  hint?: string
  balance: string | number | null
  selected: boolean
  search: Search
}) {
  return (
    <Link
      to="/kas"
      search={search}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'grid min-w-44 flex-none gap-0.5 rounded-xl border bg-card px-4 py-3 shadow-card hover:border-primary/40',
        selected ? 'border-primary ring-2 ring-primary/15' : 'border-chrome',
      )}
    >
      <span className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="truncate font-medium text-foreground">{label}</span>
        {hint ? <span className="text-xs text-faint">{hint}</span> : null}
      </span>
      <span className="text-[17px] font-semibold tracking-[-0.01em] tabular-nums">
        {balance === null ? '—' : formatRupiah(balance)}
      </span>
    </Link>
  )
}

function FilterChip({ search, children }: { search: Search; children: ReactNode }) {
  return (
    <Link
      to="/kas"
      search={search}
      className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent px-3 py-1 text-[13px] font-medium text-accent-foreground hover:bg-accent/70"
      title="Hapus filter"
    >
      <span className="truncate">{children}</span>
      <X className="size-3.5 flex-none" aria-label="Hapus filter" />
    </Link>
  )
}

function Stat({
  label,
  tone,
  children,
}: {
  label: string
  tone?: 'ok' | 'err'
  children: ReactNode
}) {
  return (
    <div className="px-5 py-3.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          'mt-0.5 text-[15px] font-semibold tabular-nums',
          tone === 'ok' && 'text-ok',
          tone === 'err' && 'text-err',
        )}
      >
        {children}
      </div>
    </div>
  )
}

type Row = CashBook['rows'][number]

function Meta({ row }: { row: Row }) {
  const parts: ReactNode[] = []
  if (row.transferId) {
    parts.push(
      row.direction === 'out'
        ? `Transfer ke ${row.transferAccountName ?? '—'}`
        : `Transfer dari ${row.transferAccountName ?? '—'}`,
    )
  } else if (row.category) parts.push(row.category.name)
  if (row.project) {
    parts.push(
      <Link
        key="project"
        to="/proyek/$id"
        params={{ id: row.project.id }}
        className="relative z-10 hover:text-foreground hover:underline"
      >
        {row.project.number}
        {row.costType && projectCostTypeLabel[row.costType] !== row.category?.name
          ? ` · ${projectCostTypeLabel[row.costType]}`
          : ''}
      </Link>,
    )
  }
  if (row.vendor) {
    parts.push(
      <Link
        key="vendor"
        to="/kas"
        search={{ vendor: row.vendor.id }}
        className="relative z-10 hover:text-foreground hover:underline"
      >
        ke {row.vendor.name}
      </Link>,
    )
  }
  if (row.source === 'import') parts.push('Impor')
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-faint">
      {parts.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed order of labels
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 ? <span aria-hidden="true">·</span> : null}
          {p}
        </span>
      ))}
      {row.receiptFileId ? <Paperclip className="size-3.5" aria-label="Ada foto nota" /> : null}
    </span>
  )
}

function Transactions({
  rows,
  showAccount,
  showBalance,
  linkRows,
  empty,
}: {
  rows: Row[]
  showAccount: boolean
  showBalance: boolean
  linkRows: boolean | ((row: Row) => boolean)
  empty: string
}) {
  if (rows.length === 0) {
    return <Card className="px-5 py-10 text-center text-sm text-muted-foreground">{empty}</Card>
  }
  const linked = (r: Row) => (typeof linkRows === 'function' ? linkRows(r) : linkRows)
  const amount = (r: Row) => (
    <span className={cn('tabular-nums', r.direction === 'in' ? 'text-ok' : 'text-foreground')}>
      {r.direction === 'in' ? '+' : '−'}
      {formatRupiah(r.amount)}
    </span>
  )
  const description = (r: Row) =>
    linked(r) ? (
      <Link
        to="/kas/$id"
        params={{ id: r.id }}
        className="font-medium text-foreground after:absolute after:inset-0 hover:text-accent-foreground"
      >
        {r.description}
      </Link>
    ) : (
      <span className="font-medium text-foreground">{r.description}</span>
    )

  return (
    <>
      <Card className="divide-y divide-divider overflow-hidden sm:hidden">
        {rows.map((r) => (
          <div key={r.id} className="relative grid gap-0.5 px-4 py-3 hover:bg-subtle">
            <div className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">{description(r)}</span>
              <span className="font-medium whitespace-nowrap">{amount(r)}</span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <Meta row={r} />
              <span className="text-xs whitespace-nowrap text-faint">
                {shortDate(r.date)}
                {showAccount ? ` · ${r.account.name}` : ''}
              </span>
            </div>
          </div>
        ))}
      </Card>

      <Card className="hidden overflow-hidden sm:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Tanggal
                </th>
                <th scope="col" className={th}>
                  Keterangan
                </th>
                {showAccount ? (
                  <th scope="col" className={th}>
                    Akun
                  </th>
                ) : null}
                <th scope="col" className={cn(th, 'text-right')}>
                  Masuk
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Keluar
                </th>
                {showBalance ? (
                  <th scope="col" className={cn(th, 'text-right')}>
                    Saldo
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="relative hover:bg-subtle">
                  <td className={cn(td, 'whitespace-nowrap text-muted-foreground tabular-nums')}>
                    {shortDate(r.date)}
                  </td>
                  <td className={cn(td, 'max-w-[420px]')}>
                    <div className="truncate">{description(r)}</div>
                    <Meta row={r} />
                  </td>
                  {showAccount ? (
                    <td className={cn(td, 'whitespace-nowrap text-muted-foreground')}>
                      {r.account.name}
                    </td>
                  ) : null}
                  <td className={cn(td, 'text-right whitespace-nowrap text-ok tabular-nums')}>
                    {r.direction === 'in' ? formatRupiah(r.amount) : ''}
                  </td>
                  <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                    {r.direction === 'out' ? formatRupiah(r.amount) : ''}
                  </td>
                  {showBalance ? (
                    <td
                      className={cn(
                        td,
                        'text-right whitespace-nowrap text-muted-foreground tabular-nums',
                      )}
                    >
                      {r.balance === null ? '' : formatRupiah(r.balance)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function exportBook(rows: Row[], accountName?: string) {
  const showBalance = rows.some((r) => r.balance !== null)
  return downloadXlsx(
    accountName ? `Kas ${accountName}.xlsx` : 'Kas & bank.xlsx',
    [
      { header: 'Tanggal', width: 12 },
      { header: 'Akun', width: 18 },
      { header: 'Keterangan', width: 36 },
      { header: 'Kategori', width: 20 },
      { header: 'Proyek', width: 14 },
      { header: 'Jenis biaya', width: 14 },
      { header: 'Vendor', width: 22 },
      { header: 'Masuk', width: 16 },
      { header: 'Keluar', width: 16 },
      ...(showBalance ? [{ header: 'Saldo', width: 16 }] : []),
      { header: 'Dicatat oleh', width: 18 },
    ],
    [...rows]
      .reverse()
      .map((r) => [
        new Date(`${r.date}T00:00:00Z`),
        r.account.name,
        r.description,
        r.transferId
          ? r.direction === 'out'
            ? `Transfer ke ${r.transferAccountName ?? ''}`
            : `Transfer dari ${r.transferAccountName ?? ''}`
          : (r.category?.name ?? null),
        r.project?.number ?? null,
        r.costType ? projectCostTypeLabel[r.costType] : null,
        r.vendor?.name ?? null,
        r.direction === 'in' ? Number(r.amount) : null,
        r.direction === 'out' ? Number(r.amount) : null,
        ...(showBalance ? [r.balance === null ? null : Number(r.balance)] : []),
        r.createdByName,
      ]),
  )
}
