import { formatDecimalInput, formatRupiah, parseDecimalInput } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import {
  type CashTransferData,
  type CashTransferInput,
  cashTransferInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowDown } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Breadcrumb } from '@/components/breadcrumb'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { cashAccountsQuery } from '@/lib/cash'
import { requireCan } from '@/lib/me'

export const Route = createFileRoute('/_app/kas/transfer')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'cash.edit'),
  loader: ({ context }) => context.queryClient.ensureQueryData(cashAccountsQuery),
  component: TransferPage,
})

function TransferPage() {
  const { data: accounts } = useSuspenseQuery(cashAccountsQuery)
  const active = accounts.filter((a) => !a.archived)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const form = useForm<CashTransferInput, unknown, CashTransferData>({
    resolver: zodResolver(cashTransferInput),
    defaultValues: {
      fromAccountId: active[1]?.id ?? active[0]?.id ?? '',
      toAccountId: active[1] ? (active[0]?.id ?? '') : '',
      date: todayIn(),
      amount: '',
      description: '',
    },
  })
  const { errors } = form.formState
  const transfer = useMutation({
    mutationFn: async (json: CashTransferData) =>
      (await ok(client.api.cash.transfers.$post({ json }))).json(),
    onSuccess: async (_result, json) => {
      await queryClient.invalidateQueries({ queryKey: ['cash'] })
      await navigate({ to: '/kas', search: { periode: json.date.slice(0, 7) } })
    },
  })

  const accountOptions = (name: 'fromAccountId' | 'toAccountId') => (
    <Select id={name} aria-invalid={!!errors[name]} {...form.register(name)}>
      <option value="">Pilih akun</option>
      {active.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name} · {formatRupiah(a.balance ?? 0)}
        </option>
      ))}
    </Select>
  )

  return (
    <>
      <Breadcrumb items={[{ label: 'Kas', to: '/kas' }, { label: 'Transfer' }]} />
      <PageHeader
        title="Transfer antar akun"
        description="Misal setor kas kecil ke bank, atau tarik tunai untuk kas lapangan. Tidak dihitung sebagai pemasukan atau pengeluaran."
      />
      {active.length < 2 ? (
        <Card className="max-w-[560px] p-5 text-sm text-muted-foreground">
          Butuh minimal dua akun aktif.{' '}
          <Link to="/kas/akun" className="font-medium text-accent-foreground hover:underline">
            Tambah akun
          </Link>
        </Card>
      ) : (
        <form
          noValidate
          onSubmit={form.handleSubmit((data) => transfer.mutate(data))}
          className="grid max-w-[560px] gap-5"
        >
          {transfer.error ? (
            <p role="alert" className="rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
              {transfer.error.message}
            </p>
          ) : null}
          <Card className="grid gap-4 p-5">
            <Field id="fromAccountId" label="Dari akun" error={errors.fromAccountId?.message}>
              {accountOptions('fromAccountId')}
            </Field>
            <ArrowDown className="mx-auto size-4 text-faint" aria-hidden="true" />
            <Field id="toAccountId" label="Ke akun" error={errors.toAccountId?.message}>
              {accountOptions('toAccountId')}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="amount" label="Jumlah" error={errors.amount?.message}>
                <Input
                  id="amount"
                  inputMode="decimal"
                  placeholder="0"
                  className="text-right tabular-nums"
                  aria-invalid={!!errors.amount}
                  {...form.register('amount', {
                    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
                      const parsed = parseDecimalInput(e.target.value)
                      if (parsed !== null) form.setValue('amount', formatDecimalInput(parsed))
                    },
                  })}
                />
              </Field>
              <Field id="date" label="Tanggal" error={errors.date?.message}>
                <Input id="date" type="date" {...form.register('date')} />
              </Field>
            </div>
            <Field id="description" label="Keterangan" hint="Opsional.">
              <Input
                id="description"
                placeholder="Misal: Tarik tunai untuk kas lapangan"
                {...form.register('description')}
              />
            </Field>
          </Card>
          <div className="flex justify-end gap-2">
            <Link to="/kas" className={buttonVariants()}>
              Batal
            </Link>
            <Button type="submit" variant="primary" disabled={transfer.isPending}>
              {transfer.isPending ? 'Menyimpan…' : 'Simpan transfer'}
            </Button>
          </div>
        </form>
      )}
    </>
  )
}
