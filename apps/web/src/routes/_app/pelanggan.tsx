import { type CustomerData, type CustomerInput, customerInput } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { FileSpreadsheet, Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError, Label } from '@/components/ui/label'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { downloadXlsx } from '@/lib/excel'
import { useCan } from '@/lib/me'

export const Route = createFileRoute('/_app/pelanggan')({
  loader: ({ context }) => context.queryClient.ensureQueryData(customersQuery),
  component: CustomersPage,
})

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })

function CustomersPage() {
  const { data: customers } = useSuspenseQuery(customersQuery)
  const [adding, setAdding] = useState(false)
  const canEdit = useCan()('customers.edit')

  return (
    <>
      <PageHeader
        title="Pelanggan"
        description={`${customers.length} pelanggan terdaftar`}
        actions={
          <>
            <Button variant="ghost" onClick={() => void exportCustomers(customers)}>
              <FileSpreadsheet aria-hidden="true" />
              Export Excel
            </Button>
            {adding || !canEdit ? null : (
              <Button variant="primary" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                Tambah pelanggan
              </Button>
            )}
          </>
        }
      />

      {adding ? <CustomerForm onDone={() => setAdding(false)} /> : null}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm [&_tr:last-child_td]:border-0">
            <thead>
              <tr className="[&_th]:border-b [&_th]:border-divider [&_th]:px-5 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-xs [&_th]:font-medium [&_th]:whitespace-nowrap [&_th]:text-muted-foreground">
                <th scope="col">Nama</th>
                <th scope="col">Telepon</th>
                <th scope="col">Email</th>
                <th scope="col">NPWP</th>
                <th scope="col">Ditambahkan</th>
              </tr>
            </thead>
            <tbody className="[&_td]:border-b [&_td]:border-divider [&_td]:px-5 [&_td]:py-3 [&_td]:text-muted-foreground">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10! text-center">
                    Belum ada pelanggan. Tambahkan pelanggan pertama untuk mulai membuat penawaran.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id}>
                    <td className="font-medium text-foreground!">
                      {c.name}
                      {c.address ? (
                        <div className="mt-0.5 max-w-[360px] truncate text-xs font-normal text-faint">
                          {c.address}
                        </div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">{c.phone ?? '–'}</td>
                    <td>{c.email ?? '–'}</td>
                    <td className="whitespace-nowrap tabular-nums">{c.npwp ?? '–'}</td>
                    <td className="whitespace-nowrap">
                      {dateFormat.format(new Date(c.createdAt))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function CustomerForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient()
  const form = useForm<CustomerInput, unknown, CustomerData>({
    resolver: zodResolver(customerInput),
    defaultValues: { name: '', phone: '', email: '', address: '', npwp: '' },
  })
  const { errors } = form.formState

  const create = useMutation({
    mutationFn: async (json: CustomerData) =>
      (await ok(client.api.customers.$post({ json }))).json(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: customersQuery.queryKey })
      onDone()
    },
  })

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Pelanggan baru</CardTitle>
      </CardHeader>
      <form
        noValidate
        onSubmit={form.handleSubmit((data) => create.mutate(data))}
        className="grid gap-4 p-5 sm:grid-cols-2"
      >
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor="name">Nama pelanggan</Label>
          <Input
            id="name"
            autoFocus
            placeholder="PT Baja Makmur"
            aria-invalid={!!errors.name}
            {...form.register('name')}
          />
          <FieldError>{errors.name?.message}</FieldError>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="phone">Telepon / WhatsApp</Label>
          <Input id="phone" inputMode="tel" {...form.register('phone')} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            aria-invalid={!!errors.email}
            {...form.register('email')}
          />
          <FieldError>{errors.email?.message}</FieldError>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="npwp">NPWP</Label>
          <Input id="npwp" inputMode="numeric" {...form.register('npwp')} />
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor="address">Alamat</Label>
          <Textarea id="address" rows={2} {...form.register('address')} />
        </div>
        {create.isError ? (
          <p className="text-[13px] text-err sm:col-span-2">
            Gagal menyimpan pelanggan. Coba lagi.
          </p>
        ) : null}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" disabled={create.isPending}>
            {create.isPending ? 'Menyimpan…' : 'Simpan pelanggan'}
          </Button>
          <Button onClick={onDone}>Batal</Button>
        </div>
      </form>
    </Card>
  )
}

function exportCustomers(
  rows: {
    name: string
    phone: string | null
    email: string | null
    address: string | null
    npwp: string | null
  }[],
) {
  return downloadXlsx(
    'Pelanggan.xlsx',
    [
      { header: 'Nama', width: 32 },
      { header: 'Telepon', width: 16 },
      { header: 'Email', width: 26 },
      { header: 'Alamat', width: 44 },
      { header: 'NPWP', width: 22 },
    ],
    rows.map((c) => [c.name, c.phone, c.email, c.address, c.npwp]),
  )
}
