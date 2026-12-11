import {
  customerTaxIdKindLabel,
  customerTaxIdKinds,
  vatCollectorLabel,
  vatCollectors,
} from '@fabrikasi/core/coretax'
import { type CustomerData, type CustomerInput, customerInput } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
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
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { type Customer, customersQuery } from '@/lib/customers'
import { downloadXlsx } from '@/lib/excel'
import { requireCan, useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

const sorts = [
  { value: 'nama', label: 'Nama A–Z' },
  { value: 'terbaru', label: 'Terbaru ditambahkan' },
  { value: 'sering', label: 'Paling sering dipakai' },
] as const
type Sort = (typeof sorts)[number]['value']

const taxFilters = [
  { value: 'pkp', label: 'PKP' },
  { value: 'non-pkp', label: 'Non-PKP' },
  { value: 'tanpa-npwp', label: 'Belum ada NPWP/NIK' },
] as const
type TaxFilter = (typeof taxFilters)[number]['value']

const contactFilters = [
  { value: 'ada-telepon', label: 'Ada telepon' },
  { value: 'ada-email', label: 'Ada email' },
  { value: 'tanpa-kontak', label: 'Belum ada telepon/email' },
] as const
type ContactFilter = (typeof contactFilters)[number]['value']

type Search = Omit<ListSearch, 'periode' | 'dari' | 'sampai'> & {
  pajak?: TaxFilter
  kontak?: ContactFilter
}

export const Route = createFileRoute('/_app/pelanggan')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const { q, urut } = listSearch(search)
    return {
      q,
      urut,
      pajak: searchOneOf(
        search.pajak,
        taxFilters.map((f) => f.value),
      ),
      kontak: searchOneOf(
        search.kontak,
        contactFilters.map((f) => f.value),
      ),
    }
  },
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'customers.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(customersQuery),
  component: CustomersPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function CustomersPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const setSearch = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { data: customers } = useSuspenseQuery(customersQuery)
  const canEdit = useCan()('customers.edit')
  const [editing, setEditing] = useState<string | null>(null)

  const sort: Sort =
    searchOneOf(
      search.urut,
      sorts.map((s) => s.value),
    ) ?? 'nama'
  const filtered = Boolean(search.q || search.pajak || search.kontak)
  const rows = sortRows(
    customers.filter(
      (c) =>
        matchesText(search.q, c.name, c.contactName, c.phone, c.email, c.npwp, c.address) &&
        (search.pajak !== 'pkp' || c.pkp) &&
        (search.pajak !== 'non-pkp' || !c.pkp) &&
        (search.pajak !== 'tanpa-npwp' || !c.npwp) &&
        (search.kontak !== 'ada-telepon' || Boolean(c.phone)) &&
        (search.kontak !== 'ada-email' || Boolean(c.email)) &&
        (search.kontak !== 'tanpa-kontak' || (!c.phone && !c.email)),
    ),
    sort,
  )
  const pkpCount = customers.filter((c) => c.pkp).length

  return (
    <>
      <PageHeader
        title="Pelanggan"
        description={`${customers.length} pelanggan terdaftar${pkpCount ? `, ${pkpCount} PKP` : ''}`}
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportCustomers(rows)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {editing === 'new' || !canEdit ? null : (
              <Button variant="primary" onClick={() => setEditing('new')}>
                <Plus aria-hidden="true" />
                Tambah pelanggan
              </Button>
            )}
          </>
        }
      />

      {editing === 'new' ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Pelanggan baru</CardTitle>
          </CardHeader>
          <CustomerForm onDone={() => setEditing(null)} />
        </Card>
      ) : null}

      {customers.length > 0 ? (
        <>
          <FilterBar>
            <SearchBox
              label="Cari pelanggan"
              placeholder="Cari nama, PIC, telepon, NPWP"
              value={search.q}
              onChange={(q) => setSearch({ q })}
            />
            <FilterSelect
              label="Pajak"
              allLabel="Semua status pajak"
              options={[...taxFilters]}
              value={search.pajak}
              onChange={(pajak) => setSearch({ pajak: pajak as TaxFilter | undefined })}
            />
            <FilterSelect
              label="Kontak"
              allLabel="Semua kontak"
              options={[...contactFilters]}
              value={search.kontak}
              onChange={(kontak) => setSearch({ kontak: kontak as ContactFilter | undefined })}
            />
            <FilterSelect
              label="Urutkan"
              options={[...sorts]}
              value={sort}
              onChange={(urut) => setSearch({ urut })}
            />
          </FilterBar>
          <FilterSummary
            shown={rows.length}
            total={customers.length}
            noun="pelanggan"
            active={filtered}
            onReset={() => navigate({ search: { urut: search.urut }, replace: true })}
          />
        </>
      ) : null}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead className="hidden sm:table-header-group">
              <tr>
                <th scope="col" className={th}>
                  Nama
                </th>
                <th scope="col" className={th}>
                  Kontak
                </th>
                <th scope="col" className={th}>
                  Pajak
                </th>
                <th scope="col" className={th}>
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-muted-foreground">
                    {customers.length === 0
                      ? 'Belum ada pelanggan. Tambahkan pelanggan pertama untuk mulai membuat penawaran.'
                      : filtered
                        ? 'Tidak ada pelanggan yang cocok dengan filter.'
                        : 'Tidak ada pelanggan yang cocok.'}
                  </td>
                </tr>
              ) : (
                rows.map((c) =>
                  editing === c.id ? (
                    <tr key={c.id}>
                      <td colSpan={4} className="border-b border-divider bg-subtle/60 p-0">
                        <CustomerForm customer={c} onDone={() => setEditing(null)} />
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={c.id}
                      className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-b border-divider px-4 py-3 sm:table-row sm:border-0 sm:p-0"
                    >
                      <td
                        className={cn(
                          td,
                          'border-0 p-0 first:pl-0 sm:border-b sm:px-4 sm:py-3 sm:first:pl-5',
                        )}
                      >
                        <div className="font-medium">{c.name}</div>
                        <div className="mt-0.5 max-w-[420px] text-xs text-faint">
                          {[c.contactName ? `Up. ${c.contactName}` : null, c.address]
                            .filter(Boolean)
                            .join(' · ') || null}
                        </div>
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-1 border-0 p-0 text-muted-foreground sm:border-b sm:px-4 sm:py-3',
                        )}
                      >
                        {c.phone ? (
                          <div className="tabular-nums">{c.phone}</div>
                        ) : c.email ? null : (
                          <span className="hidden sm:inline">–</span>
                        )}
                        {c.email ? <div className="text-xs">{c.email}</div> : null}
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-1 border-0 p-0 text-muted-foreground sm:border-b sm:px-4 sm:py-3',
                        )}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={c.pkp ? 'info' : 'neutral'}>
                            {c.pkp ? 'PKP' : 'Non-PKP'}
                          </Badge>
                          {c.npwp ? (
                            <span className="text-xs tabular-nums">NPWP {c.npwp}</span>
                          ) : null}
                        </div>
                      </td>
                      <td
                        className={cn(
                          td,
                          'col-start-2 row-span-3 row-start-1 w-12 border-0 p-0 sm:border-b sm:px-4 sm:py-2',
                        )}
                      >
                        {canEdit ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Ubah ${c.name}`}
                            title="Ubah"
                            onClick={() => setEditing(c.id)}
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

function sortRows(rows: Customer[], sort: Sort) {
  const by: Record<Sort, (a: Customer, b: Customer) => number> = {
    nama: (a, b) => a.name.localeCompare(b.name, 'id'),
    terbaru: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
    sering: (a, b) => b.uses - a.uses || a.name.localeCompare(b.name, 'id'),
  }
  return [...rows].sort(by[sort])
}

const blank: CustomerInput = {
  name: '',
  contactName: '',
  phone: '',
  email: '',
  address: '',
  npwp: '',
  pkp: false,
  taxIdKind: 'npwp',
  nitku: '',
  vatCollector: null,
}

const taxIdLabel = { npwp: 'NPWP', nik: 'NIK', passport: 'Nomor paspor', other: 'Nomor identitas' }

function CustomerForm({ customer, onDone }: { customer?: Customer; onDone: () => void }) {
  const queryClient = useQueryClient()
  const form = useForm<CustomerInput, unknown, CustomerData>({
    resolver: zodResolver(customerInput),
    defaultValues: customer
      ? {
          name: customer.name,
          contactName: customer.contactName ?? '',
          phone: customer.phone ?? '',
          email: customer.email ?? '',
          address: customer.address ?? '',
          npwp: customer.npwp ?? '',
          pkp: customer.pkp,
          taxIdKind: customer.taxIdKind,
          nitku: customer.nitku ?? '',
          vatCollector: customer.vatCollector,
        }
      : blank,
  })
  const { errors } = form.formState
  const taxIdKind = form.watch('taxIdKind') ?? 'npwp'
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: customersQuery.queryKey })
    onDone()
  }

  const save = useMutation({
    mutationFn: async (json: CustomerData) =>
      customer
        ? (await ok(client.api.customers[':id'].$put({ param: { id: customer.id }, json }))).json()
        : (await ok(client.api.customers.$post({ json }))).json(),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => ok(client.api.customers[':id'].$delete({ param: { id } })),
    onSuccess: done,
  })
  const id = (field: string) => `customer-${customer?.id ?? 'new'}-${field}`

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((data) => save.mutate(data))}
      className="grid gap-4 p-5 sm:grid-cols-2"
    >
      <Field id={id('name')} label="Nama pelanggan" error={errors.name?.message}>
        <Input
          id={id('name')}
          autoFocus
          placeholder="PT Baja Makmur"
          aria-invalid={!!errors.name}
          {...form.register('name')}
        />
      </Field>
      <Field id={id('contact')} label="PIC / Up." hint="Diisikan ke Up. saat membuat penawaran">
        <Input
          id={id('contact')}
          placeholder="Bpk. Hendra, Purchasing"
          {...form.register('contactName')}
        />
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
      <Field id={id('address')} label="Alamat" className="sm:col-span-2">
        <Textarea id={id('address')} rows={2} {...form.register('address')} />
      </Field>
      <div className="grid content-start gap-2">
        <span className="text-sm font-medium">Status pajak</span>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            {...form.register('pkp')}
          />
          <span>
            Pengusaha Kena Pajak (PKP)
            <span className="block text-[13px] text-faint">
              Faktur pajak dibuat atas NPWP pelanggan ini.
            </span>
          </span>
        </label>
      </div>
      <Field id={id('tax-id-kind')} label="Identitas di faktur pajak">
        <Select id={id('tax-id-kind')} {...form.register('taxIdKind')}>
          {customerTaxIdKinds.map((k) => (
            <option key={k} value={k}>
              {customerTaxIdKindLabel[k]}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={id('npwp')} label={taxIdLabel[taxIdKind]} error={errors.npwp?.message}>
        <Input
          id={id('npwp')}
          inputMode={taxIdKind === 'npwp' || taxIdKind === 'nik' ? 'numeric' : 'text'}
          aria-invalid={!!errors.npwp}
          {...form.register('npwp')}
        />
      </Field>
      {taxIdKind === 'npwp' ? (
        <Field
          id={id('nitku')}
          label="NITKU cabang"
          hint="Kosongkan kalau faktur atas kantor pusat"
          error={errors.nitku?.message}
        >
          <Input
            id={id('nitku')}
            inputMode="numeric"
            aria-invalid={!!errors.nitku}
            {...form.register('nitku')}
          />
        </Field>
      ) : null}
      <Field id={id('vat-collector')} label="Pemungut PPN" hint="Menentukan kode transaksi faktur">
        <Select
          id={id('vat-collector')}
          {...form.register('vatCollector', { setValueAs: (v) => v || null })}
        >
          <option value="">Bukan pemungut (biasa)</option>
          {vatCollectors.map((k) => (
            <option key={k} value={k}>
              {vatCollectorLabel[k]}
            </option>
          ))}
        </Select>
      </Field>
      {save.error || remove.error ? (
        <p role="alert" className="text-sm text-err sm:col-span-2">
          {save.error?.message ?? remove.error?.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
        {customer ? (
          customer.uses === 0 ? (
            <Button
              variant="ghost"
              className="mr-auto text-err hover:text-err"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(`Hapus pelanggan ${customer.name}?`)) remove.mutate(customer.id)
              }}
            >
              <Trash2 aria-hidden="true" />
              Hapus
            </Button>
          ) : (
            <span className="mr-auto text-[13px] text-faint">
              Dipakai di {customer.uses} dokumen
            </span>
          )
        ) : null}
        <Button onClick={onDone}>Batal</Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : customer ? 'Simpan' : 'Simpan pelanggan'}
        </Button>
      </div>
    </form>
  )
}

function exportCustomers(rows: Customer[]) {
  return downloadXlsx(
    'Pelanggan.xlsx',
    [
      { header: 'Nama', width: 32 },
      { header: 'PIC', width: 22 },
      { header: 'Telepon', width: 16 },
      { header: 'Email', width: 26 },
      { header: 'Alamat', width: 44 },
      { header: 'NPWP', width: 22 },
      { header: 'PKP', width: 8 },
    ],
    rows.map((c) => [
      c.name,
      c.contactName,
      c.phone,
      c.email,
      c.address,
      c.npwp,
      c.pkp ? 'Ya' : 'Tidak',
    ]),
  )
}
