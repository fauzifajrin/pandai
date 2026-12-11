import { cashAccountKindLabel } from '@fabrikasi/core/cashbook'
import { formatDecimalInput, formatRupiah, parseDecimalInput } from '@fabrikasi/core/money'
import {
  type CashAccountData,
  type CashAccountInput,
  cashAccountInput,
  cashAccountKinds,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Banknote, Landmark, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { CashTabs } from '@/components/cash-tabs'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { cashAccountsQuery } from '@/lib/cash'
import { requireCan } from '@/lib/me'

export const Route = createFileRoute('/_app/kas/akun')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'cash.edit'),
  loader: ({ context }) => context.queryClient.ensureQueryData(cashAccountsQuery),
  component: AccountsPage,
})

type Account = ReturnType<typeof useAccounts>[number]
const useAccounts = () => useSuspenseQuery(cashAccountsQuery).data

function AccountsPage() {
  const accounts = useAccounts()
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <>
      <PageHeader
        title="Kas & bank"
        description="Akun tempat uang disimpan. Saldo dihitung dari saldo awal dan semua transaksinya."
        actions={
          editing === 'new' ? null : (
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus aria-hidden="true" />
              Tambah akun
            </Button>
          )
        }
      />
      <CashTabs />
      {editing === 'new' ? <AccountForm onDone={() => setEditing(null)} /> : null}
      <Card className="overflow-hidden">
        <ul className="divide-y divide-divider">
          {accounts.map((a) =>
            editing === a.id ? (
              <li key={a.id} className="p-0">
                <AccountForm account={a} onDone={() => setEditing(null)} embedded />
              </li>
            ) : (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <span className="flex size-9 flex-none items-center justify-center rounded-lg bg-accent-tint text-accent-foreground [&_svg]:size-[18px]">
                  {a.kind === 'bank' ? (
                    <Landmark aria-hidden="true" />
                  ) : (
                    <Banknote aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0 flex-1 basis-48">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Link
                      to="/kas"
                      search={{ akun: a.id }}
                      title="Lihat transaksinya"
                      className="truncate hover:underline"
                    >
                      {a.name}
                    </Link>
                    {a.archived ? <Badge>Diarsipkan</Badge> : null}
                  </div>
                  <div className="truncate text-[13px] text-muted-foreground">
                    {a.kind === 'bank'
                      ? [a.bankName, a.accountNumber].filter(Boolean).join(' · ') || 'Bank'
                      : 'Kas tunai'}
                    {' · '}
                    {a.transactions ?? 0} transaksi
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[15px] font-semibold tabular-nums">
                    {formatRupiah(a.balance ?? 0)}
                  </div>
                  <div className="text-xs text-faint">
                    saldo awal {formatRupiah(a.openingBalance ?? 0)}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Ubah ${a.name}`}
                  title="Ubah"
                  onClick={() => setEditing(a.id)}
                >
                  <Pencil />
                </Button>
              </li>
            ),
          )}
        </ul>
      </Card>
    </>
  )
}

function AccountForm({
  account,
  onDone,
  embedded = false,
}: {
  account?: Account
  onDone: () => void
  embedded?: boolean
}) {
  const queryClient = useQueryClient()
  const form = useForm<CashAccountInput, unknown, CashAccountData>({
    resolver: zodResolver(cashAccountInput),
    defaultValues: {
      name: account?.name ?? '',
      kind: account?.kind ?? 'bank',
      bankName: account?.bankName ?? '',
      accountNumber: account?.accountNumber ?? '',
      openingBalance: formatDecimalInput(account?.openingBalance ?? '0'),
      archived: account?.archived ?? false,
    },
  })
  const { errors } = form.formState
  const kind = useWatch({ control: form.control, name: 'kind' })
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ['cash'] })
    onDone()
  }
  const save = useMutation({
    mutationFn: async (json: CashAccountData) =>
      account
        ? (
            await ok(client.api.cash.accounts[':id'].$put({ param: { id: account.id }, json }))
          ).json()
        : (await ok(client.api.cash.accounts.$post({ json }))).json(),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async (id: string) =>
      (await ok(client.api.cash.accounts[':id'].$delete({ param: { id } }))).json(),
    onSuccess: done,
  })
  const prefix = account ? `account-${account.id}` : 'account-new'

  const body = (
    <form
      noValidate
      onSubmit={form.handleSubmit((data) => save.mutate(data))}
      className="grid gap-4 p-5 sm:grid-cols-2"
    >
      <Field id={`${prefix}-name`} label="Nama akun" error={errors.name?.message}>
        <Input
          id={`${prefix}-name`}
          placeholder="Misal: BCA Operasional"
          aria-invalid={!!errors.name}
          {...form.register('name')}
        />
      </Field>
      <Field id={`${prefix}-kind`} label="Jenis">
        <Select id={`${prefix}-kind`} {...form.register('kind')}>
          {cashAccountKinds.map((k) => (
            <option key={k} value={k}>
              {cashAccountKindLabel[k]}
            </option>
          ))}
        </Select>
      </Field>
      {kind === 'bank' ? (
        <>
          <Field id={`${prefix}-bank`} label="Bank">
            <Input id={`${prefix}-bank`} placeholder="BCA" {...form.register('bankName')} />
          </Field>
          <Field id={`${prefix}-number`} label="Nomor rekening">
            <Input
              id={`${prefix}-number`}
              inputMode="numeric"
              {...form.register('accountNumber')}
            />
          </Field>
        </>
      ) : null}
      <Field
        id={`${prefix}-opening`}
        label="Saldo awal"
        hint="Saldo sebelum transaksi pertama yang dicatat di sini."
        error={errors.openingBalance?.message}
      >
        <Input
          id={`${prefix}-opening`}
          inputMode="decimal"
          className="text-right tabular-nums"
          aria-invalid={!!errors.openingBalance}
          {...form.register('openingBalance', {
            onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
              const parsed = parseDecimalInput(e.target.value)
              if (parsed !== null) form.setValue('openingBalance', formatDecimalInput(parsed))
            },
          })}
        />
      </Field>
      {account ? (
        <label className="flex items-center gap-2 self-center text-sm sm:mt-5">
          <input type="checkbox" className="size-4 accent-primary" {...form.register('archived')} />
          Arsipkan (tidak dipakai lagi, tidak dihitung di Semua akun)
        </label>
      ) : null}
      {save.error || remove.error ? (
        <p role="alert" className="text-sm text-err sm:col-span-2">
          {save.error?.message ?? remove.error?.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
        {account && account.transactions === 0 ? (
          <Button
            variant="ghost"
            className="mr-auto text-err hover:text-err"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Hapus akun ${account.name}?`)) remove.mutate(account.id)
            }}
          >
            <Trash2 aria-hidden="true" />
            Hapus akun
          </Button>
        ) : null}
        <Button onClick={onDone}>Batal</Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : account ? 'Simpan' : 'Tambah akun'}
        </Button>
      </div>
    </form>
  )

  if (embedded) return <div className="bg-subtle/60">{body}</div>
  return (
    <Card className="mb-5">
      <CardHeader>
        <CardTitle>Akun baru</CardTitle>
      </CardHeader>
      {body}
    </Card>
  )
}
