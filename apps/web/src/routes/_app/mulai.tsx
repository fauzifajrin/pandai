import { type JobKind, jobKindLabel, jobKinds } from '@fabrikasi/core/costing'
import { formatRupiah } from '@fabrikasi/core/money'
import {
  type Branding,
  type BrandingInput,
  type BusinessProfile,
  type BusinessProfileInput,
  brandingInput,
  businessProfileInput,
  taxStatuses,
} from '@fabrikasi/core/schemas'
import { type SetupStep, setupStepText } from '@fabrikasi/core/setup'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Check, ChevronDown, FileText, MessageCircle, UserPlus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { Choices } from '@/components/cash-transaction-form'
import { ImageUpload } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { authClient } from '@/lib/auth'
import { meQuery, requireCan, useTenant } from '@/lib/me'
import { type Onboarding, onboardingQuery } from '@/lib/onboarding'
import { formatTimestamp, quoteLinkUrl, quoteWhatsappText } from '@/lib/quotes'
import { cn, whatsappUrl } from '@/lib/utils'

export const Route = createFileRoute('/_app/mulai')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'settings.edit'),
  loader: ({ context }) => context.queryClient.ensureQueryData(onboardingQuery),
  component: SetupPage,
})

function SetupPage() {
  const { data } = useSuspenseQuery(onboardingQuery)
  // null: follow the first unfinished step; false: all closed.
  const [open, setOpen] = useState<SetupStep | false | null>(null)
  const current = data.steps.find((s) => !s.done)?.key ?? false
  const isOpen = (key: SetupStep) => (open === null ? current : open) === key
  const toggle = (key: SetupStep) => setOpen(isOpen(key) ? false : key)
  const total = data.steps.length

  const content: Record<SetupStep, ReactNode> = {
    account: <AccountStep />,
    business: <BusinessStep data={data} onSaved={() => setOpen(null)} />,
    branding: <BrandingStep data={data} onSaved={() => setOpen(null)} />,
    catalog: <CatalogStep data={data} />,
    firstQuote: <FirstQuoteStep data={data} />,
    team: <TeamStep />,
  }

  return (
    <div className="mx-auto max-w-[760px]">
      <PageHeader
        title="Siapkan usahamu"
        description="Enam langkah, sekitar 15 menit. Bisa dilanjutkan kapan saja dari dashboard."
      />
      <Card className="mb-5 p-5">
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <span className="font-medium">
            {data.complete
              ? 'Semua langkah selesai. Pandai siap dipakai.'
              : `${data.doneCount} dari ${total} langkah selesai`}
          </span>
          {data.complete ? (
            <Link to="/dashboard" className="font-medium text-accent-foreground hover:underline">
              Ke dashboard
            </Link>
          ) : null}
        </div>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-subtle"
          role="progressbar"
          aria-label="Kemajuan setup"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={data.doneCount}
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${(data.doneCount / total) * 100}%` }}
          />
        </div>
      </Card>

      <ol className="grid gap-3">
        {data.steps.map((step, i) => {
          const info = setupStepText(step.key, step.done, Boolean(data.firstQuote))
          const expanded = isOpen(step.key)
          return (
            <li key={step.key} id={`langkah-${step.key}`}>
              <Card className={cn('overflow-hidden', expanded && 'ring-2 ring-primary/15')}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left hover:bg-hover/50"
                  aria-expanded={expanded}
                  onClick={() => toggle(step.key)}
                >
                  <span
                    className={cn(
                      'flex size-7 flex-none items-center justify-center rounded-full text-[13px] font-semibold',
                      step.done
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-input bg-card text-muted-foreground',
                    )}
                  >
                    {step.done ? <Check className="size-4" aria-label="Selesai" /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{info.title}</span>
                    <span className="block text-[13px] text-muted-foreground">{info.hint}</span>
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-4 flex-none text-faint transition-transform',
                      expanded && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {expanded ? (
                  <div className="border-t border-divider px-5 py-4">{content[step.key]}</div>
                ) : null}
              </Card>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function useSave() {
  const queryClient = useQueryClient()
  return async (next: Onboarding) => {
    queryClient.setQueryData(onboardingQuery.queryKey, next)
    await queryClient.invalidateQueries({ queryKey: ['settings'] })
    await queryClient.invalidateQueries({ queryKey: ['costing'] })
    // The business name is the tenant name in the sidebar.
    await queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
  }
}

function AccountStep() {
  const { data: session } = authClient.useSession()
  return (
    <p className="text-sm text-muted-foreground">
      Masuk sebagai <span className="font-medium text-foreground">{session?.user.email}</span>. Satu
      akun bisa dipakai untuk beberapa usaha.
    </p>
  )
}

const taxStatusLabel = { pkp: 'PKP, pungut PPN', non_pkp: 'Non-PKP' } as const

function BusinessStep({ data, onSaved }: { data: Onboarding; onSaved: () => void }) {
  const saved = useSave()
  const form = useForm<BusinessProfileInput, unknown, BusinessProfile>({
    resolver: zodResolver(businessProfileInput),
    defaultValues: {
      name: data.business.name,
      mainJobKind: (data.business.mainJobKind ?? '') as JobKind,
      taxStatus: data.business.taxStatus ?? undefined,
      npwp: data.business.npwp,
    },
  })
  const { errors } = form.formState
  const taxStatus = useWatch({ control: form.control, name: 'taxStatus' })
  const save = useMutation({
    mutationFn: async (json: BusinessProfile) =>
      (await ok(client.api.onboarding.business.$put({ json }))).json(),
    onSuccess: async (next) => {
      await saved(next)
      onSaved()
    },
  })

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((d) => save.mutate(d))}
      className="grid gap-4 sm:grid-cols-2"
    >
      <Field id="setup-name" label="Nama usaha" error={errors.name?.message}>
        <Input id="setup-name" aria-invalid={!!errors.name} {...form.register('name')} />
      </Field>
      <Field
        id="setup-kind"
        label="Jenis pekerjaan utama"
        error={errors.mainJobKind?.message}
        hint="Dipakai untuk template HPP dan contoh penawaran."
      >
        <Select
          id="setup-kind"
          aria-invalid={!!errors.mainJobKind}
          {...form.register('mainJobKind')}
        >
          <option value="">Pilih…</option>
          {jobKinds.map((k) => (
            <option key={k} value={k}>
              {jobKindLabel[k]}
            </option>
          ))}
        </Select>
      </Field>
      <Controller
        control={form.control}
        name="taxStatus"
        render={({ field }) => (
          <div>
            <Choices
              name="taxStatus"
              legend="Status pajak usaha"
              options={taxStatuses}
              value={field.value}
              onChange={field.onChange}
              labels={taxStatusLabel}
            />
            {errors.taxStatus ? (
              <p className="mt-1 text-[13px] text-err">{errors.taxStatus.message}</p>
            ) : (
              <p className="mt-1 text-[13px] text-faint">
                {taxStatus === 'non_pkp'
                  ? 'Penawaran dan invoice dibuat tanpa PPN.'
                  : 'PKP menambahkan PPN 12% (DPP nilai lain) ke penawaran dan invoice.'}
              </p>
            )}
          </div>
        )}
      />
      {taxStatus === 'pkp' ? (
        <Field id="setup-npwp" label="NPWP usaha" error={errors.npwp?.message}>
          <Input
            id="setup-npwp"
            inputMode="numeric"
            aria-invalid={!!errors.npwp}
            {...form.register('npwp')}
          />
        </Field>
      ) : null}
      {save.error ? (
        <p role="alert" className="text-sm text-err sm:col-span-2">
          {save.error.message}
        </p>
      ) : null}
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : 'Simpan & lanjut'}
        </Button>
      </div>
    </form>
  )
}

function BrandingStep({ data, onSaved }: { data: Onboarding; onSaved: () => void }) {
  const saved = useSave()
  const form = useForm<BrandingInput, unknown, Branding>({
    resolver: zodResolver(brandingInput),
    defaultValues: {
      logoFileId: data.branding.logo?.id ?? null,
      bankName: data.branding.bankName,
      bankAccountNumber: data.branding.bankAccountNumber,
      bankAccountName: data.branding.bankAccountName || data.business.name,
    },
  })
  const { errors } = form.formState
  const logo = useWatch({ control: form.control, name: 'logoFileId' })
  const save = useMutation({
    mutationFn: async (json: Branding) =>
      (await ok(client.api.onboarding.branding.$put({ json }))).json(),
    onSuccess: async (next) => {
      await saved(next)
      onSaved()
    },
  })

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((d) => save.mutate(d))}
      className="grid gap-4 sm:grid-cols-3"
    >
      <div className="sm:col-span-3">
        <Controller
          control={form.control}
          name="logoFileId"
          render={({ field }) => (
            <ImageUpload
              kind="logo"
              label="Logo"
              hint="PNG transparan paling rapi. Tampil di kop dokumen dan link penawaran."
              value={field.value ?? null}
              onChange={(id) => field.onChange(id)}
            />
          )}
        />
      </div>
      <Field id="setup-bank" label="Bank" error={errors.bankName?.message}>
        <Input
          id="setup-bank"
          placeholder="BCA"
          aria-invalid={!!errors.bankName}
          {...form.register('bankName')}
        />
      </Field>
      <Field id="setup-account" label="No. rekening" error={errors.bankAccountNumber?.message}>
        <Input
          id="setup-account"
          inputMode="numeric"
          aria-invalid={!!errors.bankAccountNumber}
          {...form.register('bankAccountNumber')}
        />
      </Field>
      <Field id="setup-holder" label="Atas nama" error={errors.bankAccountName?.message}>
        <Input
          id="setup-holder"
          aria-invalid={!!errors.bankAccountName}
          {...form.register('bankAccountName')}
        />
      </Field>
      {save.error ? (
        <p role="alert" className="text-sm text-err sm:col-span-3">
          {save.error.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-3">
        {logo ? null : (
          <span className="mr-auto text-[13px] text-faint">
            Rekening bisa disimpan dulu; langkah ini selesai setelah logo diunggah.
          </span>
        )}
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? 'Menyimpan…' : 'Simpan & lanjut'}
        </Button>
      </div>
    </form>
  )
}

function CatalogStep({ data }: { data: Onboarding }) {
  const done = data.steps.find((s) => s.key === 'catalog')?.done
  if (!done) {
    return (
      <p className="text-sm text-muted-foreground">
        Terisi otomatis setelah profil usaha disimpan.
      </p>
    )
  }
  const kind = data.business.mainJobKind
  return (
    <div className="grid gap-3 text-sm">
      <p className="text-muted-foreground">
        Profil baja standar dengan beratnya, tarif upah &amp; jasa, dan template HPP
        {kind && kind !== 'other' ? ` (termasuk ${jobKindLabel[kind].toLowerCase()})` : ''} sudah
        siap. Harganya masih 0: isi harga dari supplier dan upah tukangmu supaya HPP tepat.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link to="/estimasi/material" className={buttonVariants({ size: 'sm' })}>
          Katalog material
        </Link>
        <Link to="/estimasi/tarif" className={buttonVariants({ size: 'sm' })}>
          Tarif upah &amp; jasa
        </Link>
        <Link to="/estimasi/template" className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
          Template HPP
        </Link>
      </div>
    </div>
  )
}

function FirstQuoteStep({ data }: { data: Onboarding }) {
  const quote = data.firstQuote
  const queryClient = useQueryClient()
  const org = useTenant()
  const [phone, setPhone] = useState('')
  const tested = useMutation({
    mutationFn: async () => (await ok(client.api.onboarding['whatsapp-test'].$post())).json(),
    onSuccess: (next) => queryClient.setQueryData(onboardingQuery.queryKey, next),
  })

  if (!quote) {
    return (
      <div className="grid gap-3 text-sm">
        <p className="text-muted-foreground">
          Mulai dari contoh{' '}
          {data.business.mainJobKind
            ? `pekerjaan ${jobKindLabel[data.business.mainJobKind].toLowerCase()}`
            : 'pekerjaan fabrikasi'}{' '}
          dengan harga pasaran, lalu ganti pelanggan dan harganya.
        </p>
        <div>
          <Link
            to="/penawaran/baru"
            search={{ contoh: true }}
            className={buttonVariants({ variant: 'primary', size: 'sm' })}
          >
            <FileText aria-hidden="true" />
            Buat penawaran contoh
          </Link>
        </div>
      </div>
    )
  }

  const summary = (
    <p className="text-sm">
      <Link
        to="/penawaran/$id"
        params={{ id: quote.id }}
        className="font-medium text-accent-foreground hover:underline"
      >
        {quote.number}
      </Link>{' '}
      <span className="text-muted-foreground">
        · {quote.customerName} · {formatRupiah(quote.total)}
      </span>
    </p>
  )

  if (!quote.linkToken) {
    return (
      <div className="grid gap-2">
        {summary}
        <p className="text-sm text-muted-foreground">
          Buka penawarannya lalu klik <strong className="font-medium">Kirim ke pelanggan</strong>{' '}
          untuk membuat link pelanggan. Setelah itu kembali ke sini untuk tes kirim ke WhatsApp
          sendiri.
        </p>
      </div>
    )
  }

  const text = quoteWhatsappText({
    ...quote,
    companyName: org?.name ?? data.business.name,
    url: quoteLinkUrl(quote.linkToken),
  })
  return (
    <div className="grid gap-3">
      {summary}
      {data.waTestedAt ? (
        <p className="text-sm text-ok">Tes terkirim {formatTimestamp(data.waTestedAt)}.</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Kirim ke nomormu sendiri untuk melihat pesan dan link yang diterima pelanggan.
        </p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Field id="setup-phone" label="Nomor WhatsApp kamu" className="w-full sm:w-56">
          <Input
            id="setup-phone"
            inputMode="tel"
            placeholder="0812…"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <a
          href={whatsappUrl(text, phone)}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: data.waTestedAt ? 'default' : 'primary' })}
          onClick={() => tested.mutate()}
        >
          <MessageCircle aria-hidden="true" />
          {data.waTestedAt ? 'Kirim tes lagi' : 'Kirim tes ke WA saya'}
        </a>
      </div>
    </div>
  )
}

function TeamStep() {
  return (
    <div className="grid gap-3 text-sm">
      <p className="text-muted-foreground">
        Undang admin, bagian keuangan, estimator atau mandor. Tiap peran hanya melihat yang perlu;
        lapangan tidak melihat HPP dan margin.
      </p>
      <div>
        <Link to="/pengaturan/pengguna" className={buttonVariants({ size: 'sm' })}>
          <UserPlus aria-hidden="true" />
          Undang anggota
        </Link>
      </div>
    </div>
  )
}
