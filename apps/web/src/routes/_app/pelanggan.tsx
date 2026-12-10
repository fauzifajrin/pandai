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
import { FileSpreadsheet, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Field } from '@/components/form-field'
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

export const Route = createFileRoute('/_app/pelanggan')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'customers.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(customersQuery),
  component: CustomersPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-4 py-3 align-top first:pl-5 last:pr-5'

function CustomersPage() {
  const { data: customers } = useSuspenseQuery(customersQuery)
  const canEdit = useCan()('customers.edit')
  const [editing, setEditing] = useState<string | null>(null)
  const [q, setQ] = useState('')

  const needle = q.trim().toLowerCase()
  const rows = needle
    ? customers.filter((c) =>
        [c.name, c.contactName, c.phone, c.email, c.npwp]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle),
      )
    : customers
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
        <div className="relative mb-4 w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari pelanggan"
            placeholder="Cari nama, PIC, telepon, NPWP"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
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
