import { formatRupiah, sumDecimals } from '@fabrikasi/core/money'
import { type VendorData, type VendorInput, vendorInput } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FileSpreadsheet, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Field } from '@/components/form-field'
import {
  FilterBar,
  FilterSelect,
  FilterSummary,
  type ListSearch,
  listSearch,
  matchesText,
  SearchBox,
  searchOneOf,
} from '@/components/list-filters'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { shortDate } from '@/lib/cash'
import { downloadXlsx } from '@/lib/excel'
import { requireCan, useCan } from '@/lib/me'
import { cn } from '@/lib/utils'
import { type Vendor, vendorsQuery } from '@/lib/vendors'

const sorts = [
  { value: 'nama', label: 'Nama A–Z' },
  { value: 'dibayar', label: 'Total dibayar terbesar' },
  { value: 'terakhir', label: 'Terakhir dibayar' },
  { value: 'hutang', label: 'Hutang PO terbesar' },
] as const
type Sort = (typeof sorts)[number]['value']

const spendFilters = [
  { value: 'hutang', label: 'Ada hutang PO' },
  { value: 'pernah', label: 'Pernah dibayar' },
  { value: 'belum', label: 'Belum pernah dibayar' },
] as const
type SpendFilter = (typeof spendFilters)[number]['value']

type Search = Omit<ListSearch, 'periode' | 'dari' | 'sampai'> & {
  bayar?: SpendFilter
  /** Also list vendors switched off. */
  nonaktif?: boolean
}

export const Route = createFileRoute('/_app/vendor')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const { q, urut } = listSearch(search)
    return {
      q,
      urut,
      bayar: searchOneOf(
        search.bayar,
        spendFilters.map((f) => f.value),
      ),
      nonaktif: search.nonaktif === true || search.nonaktif === 'true' ? true : undefined,
    }
  },
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'vendors.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(vendorsQuery),
  component: VendorsPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function VendorsPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { data: vendors } = useSuspenseQuery(vendorsQuery)
  const can = useCan()
  const canEdit = can('vendors.edit')
  const canSeeCash = can('cash.view')
  const [editing, setEditing] = useState<string | null>(null)

  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'nama'
  const filtered = Boolean(search.q || search.bayar)
  const visible = vendors.filter((v) => search.nonaktif || v.active)
  const rows = sortRows(
    visible.filter(
      (v) =>
        matchesText(search.q, v.name, v.supplies, v.contactName, v.phone, v.npwp) &&
        (search.bayar !== 'hutang' || Number(v.payable) > 0) &&
        (search.bayar !== 'pernah' || v.payments > 0) &&
        (search.bayar !== 'belum' || v.payments === 0),
    ),
    sort,
  )
  const inactive = vendors.filter((v) => !v.active).length

  return (
    <>
      <PageHeader
        title="Vendor"
        description="Supplier material dan subkon. Pilih vendornya saat mencatat uang keluar di Kas, supaya belanja per vendor terlihat."
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportVendors(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {editing === 'new' || !canEdit ? null : (
              <Button variant="primary" onClick={() => setEditing('new')}>
                <Plus aria-hidden="true" />
                Tambah vendor
              </Button>
            )}
          </>
        }
      />

      {editing === 'new' ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Vendor baru</CardTitle>
          </CardHeader>
          <VendorForm onDone={() => setEditing(null)} />
        </Card>
      ) : null}

      {vendors.length > 0 ? (
        <>
          <FilterBar>
            <SearchBox
              label="Cari vendor"
              placeholder="Cari nama, barang/jasa, PIC"
              value={search.q}
              onChange={(q) => setSearch({ q })}
            />
            <FilterSelect
              label="Pembayaran"
              allLabel="Semua vendor"
              options={[...spendFilters]}
              value={search.bayar}
              onChange={(bayar) => setSearch({ bayar: bayar as SpendFilter | undefined })}
            />
            <FilterSelect
              label="Urutkan"
              options={[...sorts]}
              value={sort}
              onChange={(urut) => setSearch({ urut })}
            />
            {inactive > 0 ? (
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={Boolean(search.nonaktif)}
                  onChange={(e) => setSearch({ nonaktif: e.target.checked || undefined })}
                />
                Tampilkan nonaktif ({inactive})
              </label>
            ) : null}
          </FilterBar>
          <FilterSummary
            shown={rows.length}
            total={visible.length}
            noun="vendor"
            active={filtered}
            onReset={() =>
              navigate({ search: { urut: search.urut, nonaktif: search.nonaktif }, replace: true })
            }
          >
            {rows.some((v) => v.payments > 0) ? (
              <span>
                Dibayar{' '}
                <span className="font-medium text-foreground tabular-nums">
                  {formatRupiah(sumDecimals(rows.map((v) => v.totalPaid)))}
                </span>
                {rows.some((v) => Number(v.payable) > 0) ? (
                  <>
                    {' '}
                    · hutang PO{' '}
                    <span className="font-medium text-foreground tabular-nums">
                      {formatRupiah(sumDecimals(rows.map((v) => v.payable)))}
                    </span>
                  </>
                ) : null}
              </span>
            ) : null}
          </FilterSummary>
        </>
      ) : null}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead className="hidden sm:table-header-group">
              <tr>
                <th scope="col" className={th}>
                  Vendor
                </th>
                <th scope="col" className={th}>
                  Kontak
                </th>
                <th scope="col" className={th}>
                  Rekening
                </th>
                <th scope="col" className={cn(th, 'text-right')}>
                  Total dibayar
                </th>
                <th scope="col" className={th}>
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-muted-foreground">
                    {vendors.length === 0
                      ? 'Belum ada vendor. Tambahkan supplier besi, toko consumable, atau subkon langganan.'
                      : filtered
                        ? 'Tidak ada vendor yang cocok dengan filter.'
                        : 'Tidak ada vendor yang cocok.'}
                  </td>
                </tr>
              ) : (
                rows.map((v) =>
                  editing === v.id ? (
                    <tr key={v.id}>
                      <td colSpan={5} className="border-b border-divider bg-subtle/60 p-0">
                        <VendorForm vendor={v} onDone={() => setEditing(null)} />
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={v.id}
                      className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-b border-divider px-4 py-3 sm:table-row sm:border-0 sm:p-0"
                    >
                      <td
                        className={cn(
                          td,
                          'border-0 p-0 first:pl-0 sm:border-b sm:px-4 sm:py-3 sm:first:pl-5',
                        )}
                      >
                        <div className="flex items-center gap-2 font-medium">
                          {v.name}
                          {v.active ? null : <Badge>Nonaktif</Badge>}
                        </div>
                        {v.supplies ? (
                          <div className="mt-0.5 text-xs text-faint">{v.supplies}</div>
                        ) : null}
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-1 border-0 p-0 text-muted-foreground sm:border-b sm:px-4 sm:py-3',
                        )}
                      >
                        {v.contactName ? <div>{v.contactName}</div> : null}
                        {v.phone || v.email ? (
                          <div className="text-xs tabular-nums">
                            {[v.phone, v.email].filter(Boolean).join(' · ')}
                          </div>
                        ) : v.contactName ? null : (
                          <span className="hidden sm:inline">–</span>
                        )}
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-1 border-0 p-0 text-xs text-muted-foreground sm:border-b sm:px-4 sm:py-3',
                        )}
                      >
                        {v.bankAccount ? (
                          <>
                            <div className="tabular-nums">
                              {[v.bankName, v.bankAccount].filter(Boolean).join(' ')}
                            </div>
                            {v.bankHolder ? <div>a.n. {v.bankHolder}</div> : null}
                          </>
                        ) : (
                          <span className="hidden sm:inline">–</span>
                        )}
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-1 border-0 p-0 sm:border-b sm:px-4 sm:py-3 sm:text-right',
                        )}
                      >
                        {v.payments > 0 ? (
                          <>
                            {canSeeCash ? (
                              <Link
                                to="/kas"
                                search={{ vendor: v.id }}
                                className="font-medium tabular-nums hover:text-accent-foreground hover:underline"
                              >
                                {formatRupiah(v.totalPaid)}
                              </Link>
                            ) : (
                              <span className="font-medium tabular-nums">
                                {formatRupiah(v.totalPaid)}
                              </span>
                            )}
                            <div className="text-xs text-faint">
                              {v.payments}× · terakhir{' '}
                              {v.lastPaidOn ? shortDate(v.lastPaidOn) : '–'}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-faint">Belum ada</span>
                        )}
                        {Number(v.payable) > 0 ? (
                          <div className="text-xs font-medium text-warn tabular-nums">
                            Hutang PO {formatRupiah(v.payable)}
                          </div>
                        ) : null}
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-2 row-span-4 row-start-1 w-12 border-0 p-0 sm:border-b sm:px-4 sm:py-2',
                        )}
                      >
                        {canEdit ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Ubah ${v.name}`}
                            title="Ubah"
                            onClick={() => setEditing(v.id)}
                          >
                            <Pencil />
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ),
                )
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

const blank: VendorInput = {
  name: '',
  supplies: '',
  contactName: '',
  phone: '',
  email: '',
  address: '',
  npwp: '',
  bankName: '',
  bankAccount: '',
  bankHolder: '',
  notes: '',
  active: true,
}

function VendorForm({ vendor, onDone }: { vendor?: Vendor; onDone: () => void }) {
  const queryClient = useQueryClient()
  const form = useForm<VendorInput, unknown, VendorData>({
    resolver: zodResolver(vendorInput),
    defaultValues: vendor
      ? {
          name: vendor.name,
          supplies: vendor.supplies ?? '',
          contactName: vendor.contactName ?? '',
          phone: vendor.phone ?? '',
          email: vendor.email ?? '',
          address: vendor.address ?? '',
          npwp: vendor.npwp ?? '',
          bankName: vendor.bankName ?? '',
          bankAccount: vendor.bankAccount ?? '',
          bankHolder: vendor.bankHolder ?? '',
          notes: vendor.notes ?? '',
          active: vendor.active,
        }
      : blank,
  })
  const { errors } = form.formState
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ['vendors'] })
    onDone()
  }
  const save = useMutation({
    mutationFn: async (json: VendorData) =>
      vendor
        ? (await ok(client.api.vendors[':id'].$put({ param: { id: vendor.id }, json }))).json()
        : (await ok(client.api.vendors.$post({ json }))).json(),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => ok(client.api.vendors[':id'].$delete({ param: { id } })),
    onSuccess: done,
  })
  const id = (field: string) => `vendor-${vendor?.id ?? 'new'}-${field}`

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((data) => save.mutate(data))}
      className="grid gap-4 p-5 sm:grid-cols-3"
    >
      <Field id={id('name')} label="Nama vendor" error={errors.name?.message}>
        <Input
          id={id('name')}
          autoFocus
          placeholder="Toko Besi Sumber Rejeki"
          aria-invalid={!!errors.name}
          {...form.register('name')}
        />
      </Field>
      <Field id={id('supplies')} label="Barang / jasa" className="sm:col-span-2">
        <Input
          id={id('supplies')}
          placeholder="Besi WF & plat, galvanis, sewa crane"
          {...form.register('supplies')}
        />
      </Field>
      <Field id={id('contact')} label="PIC">
        <Input id={id('contact')} {...form.register('contactName')} />
      </Field>
      <Field id={id('phone')} label="Telepon / WhatsApp">
        <Input id={id('phone')} inputMode="tel" {...form.register('phone')} />
      </Field>
      <Field id={id('email')} label="Email" error={errors.email?.message}>
        <Input
          id={id('email')}
          type="email"
          aria-invalid={!!errors.email}
          {...form.register('email')}
        />
      </Field>
      <Field id={id('bank')} label="Bank">
        <Input id={id('bank')} placeholder="BCA" {...form.register('bankName')} />
      </Field>
      <Field id={id('account')} label="No. rekening">
        <Input id={id('account')} inputMode="numeric" {...form.register('bankAccount')} />
      </Field>
      <Field id={id('holder')} label="Atas nama">
        <Input id={id('holder')} {...form.register('bankHolder')} />
      </Field>
      <Field id={id('address')} label="Alamat" className="sm:col-span-2">
        <Textarea id={id('address')} rows={2} {...form.register('address')} />
      </Field>
      <Field id={id('npwp')} label="NPWP">
        <Input id={id('npwp')} inputMode="numeric" {...form.register('npwp')} />
      </Field>
      <Field id={id('notes')} label="Catatan" className="sm:col-span-3">
        <Textarea
          id={id('notes')}
          rows={2}
          placeholder="Termin bayar, minimal order, jam operasional"
          {...form.register('notes')}
        />
      </Field>
      {vendor ? (
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" className="size-4 accent-primary" {...form.register('active')} />
          Aktif (muncul di pilihan vendor saat mencatat kas)
        </label>
      ) : null}
      {save.error || remove.error ? (
        <p role="alert" className="text-sm text-err sm:col-span-3">
          {save.error?.message ?? remove.error?.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-3">
        {vendor ? (
          vendor.payments === 0 ? (
            <Button
              variant="ghost"
              className="mr-auto text-err hover:text-err"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(`Hapus vendor ${vendor.name}?`)) remove.mutate(vendor.id)
              }}
            >
              <Trash2 aria-hidden="true" />
              Hapus
            </Button>
          ) : (
            <span className="mr-auto text-[13px] text-faint">
              Punya {vendor.payments} transaksi; nonaktifkan kalau tidak dipakai lagi.
            </span>
          )
        ) : null}
        <Button onClick={onDone}>Batal</Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : vendor ? 'Simpan' : 'Simpan vendor'}
        </Button>
      </div>
    </form>
  )
}

function sortRows(rows: Vendor[], sort: Sort) {
  const by: Record<Sort, (a: Vendor, b: Vendor) => number> = {
    nama: (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'id'),
    dibayar: (a, b) => Number(b.totalPaid) - Number(a.totalPaid),
    // Never paid goes last.
    terakhir: (a, b) => (b.lastPaidOn ?? '').localeCompare(a.lastPaidOn ?? ''),
    hutang: (a, b) => Number(b.payable) - Number(a.payable),
  }
  return [...rows].sort(by[sort])
}

function exportVendors(rows: Vendor[]) {
  return downloadXlsx(
    'Vendor.xlsx',
    [
      { header: 'Nama', width: 30 },
      { header: 'Barang / jasa', width: 28 },
      { header: 'PIC', width: 20 },
      { header: 'Telepon', width: 16 },
      { header: 'Email', width: 24 },
      { header: 'Alamat', width: 40 },
      { header: 'NPWP', width: 22 },
      { header: 'Bank', width: 10 },
      { header: 'No. rekening', width: 18 },
      { header: 'Atas nama', width: 22 },
      { header: 'Total dibayar', width: 16, format: '#,##0' },
      { header: 'Aktif', width: 8 },
    ],
    rows.map((v) => [
      v.name,
      v.supplies,
      v.contactName,
      v.phone,
      v.email,
      v.address,
      v.npwp,
      v.bankName,
      v.bankAccount,
      v.bankHolder,
      Number(v.totalPaid),
      v.active ? 'Ya' : 'Tidak',
    ]),
  )
}
