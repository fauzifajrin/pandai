import {
  type CompanyProfile,
  type CompanyProfileInput,
  companyProfileInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Controller, useForm } from 'react-hook-form'
import { ImageUpload } from '@/components/file-upload'
import { Field, FormActions } from '@/components/form-field'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { meQuery } from '@/lib/me'
import { settingsQuery } from '@/lib/settings'

export const Route = createFileRoute('/_app/pengaturan/')({
  component: CompanyProfilePage,
})

function CompanyProfilePage() {
  const { data } = useSuspenseQuery(settingsQuery)
  const queryClient = useQueryClient()
  const form = useForm<CompanyProfileInput, unknown, CompanyProfile>({
    resolver: zodResolver(companyProfileInput),
    defaultValues: { ...data.company, pkpDate: data.company.pkpDate ?? '' },
  })
  const { errors, isDirty } = form.formState

  const save = useMutation({
    mutationFn: async (json: CompanyProfile) =>
      (await ok(client.api.settings.company.$put({ json }))).json(),
    onSuccess: (saved) => {
      queryClient.setQueryData(settingsQuery.queryKey, saved)
      form.reset({ ...saved.company, pkpDate: saved.company.pkpDate ?? '' })
      // The company name is the organization name shown in the sidebar.
      queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
    },
  })

  const text = (name: keyof CompanyProfileInput, label: string, extra?: object) => (
    <Field id={name} label={label} error={errors[name]?.message}>
      <Input id={name} aria-invalid={!!errors[name]} {...extra} {...form.register(name)} />
    </Field>
  )

  return (
    <form noValidate onSubmit={form.handleSubmit((d) => save.mutate(d))}>
      <fieldset disabled={!data.canEdit} className="grid gap-6">
        <Card>
          <CardHeader className="block">
            <CardTitle>Kop surat</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Tampil di bagian atas setiap dokumen.
            </p>
          </CardHeader>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            {text('name', 'Nama perusahaan', { autoComplete: 'organization' })}
            {text('tagline', 'Tagline', { placeholder: 'Fabrikasi baja & stainless' })}
            <Field
              id="address"
              label="Alamat workshop"
              error={errors.address?.message}
              className="sm:col-span-2"
            >
              <Textarea id="address" rows={2} {...form.register('address')} />
            </Field>
            {text('email', 'Email', { type: 'email', autoComplete: 'email' })}
            {text('website', 'Website', { placeholder: 'logamprima.co.id' })}
            {text('contact', 'Kontak (CP)', { placeholder: 'Rudi · 0812-0000-1234' })}
          </div>
        </Card>

        <Card>
          <CardHeader className="block">
            <CardTitle>Logo, tanda tangan &amp; stempel</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Gambar di kop dan blok tanda tangan dokumen. PNG transparan paling rapi.
            </p>
          </CardHeader>
          <div className="grid gap-5 p-5 sm:grid-cols-3">
            {(
              [
                ['logoFileId', 'logo', 'Logo', 'Juga tampil di link penawaran untuk pelanggan.'],
                ['signatureFileId', 'signature', 'Tanda tangan', undefined],
                ['stampFileId', 'stamp', 'Stempel', undefined],
              ] as const
            ).map(([name, kind, label, hint]) => (
              <Controller
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <ImageUpload
                    kind={kind}
                    label={label}
                    hint={hint}
                    value={field.value ?? null}
                    onChange={(id) => field.onChange(id)}
                    disabled={!data.canEdit}
                  />
                )}
              />
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader className="block">
            <CardTitle>Rekening, pajak &amp; tanda tangan</CardTitle>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Dipakai di penawaran, invoice dan kwitansi.
            </p>
          </CardHeader>
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            {text('bankName', 'Bank', { placeholder: 'Bank Mandiri' })}
            {text('bankAccountName', 'Atas nama')}
            {text('bankAccountNumber', 'Nomor rekening', { inputMode: 'numeric' })}
            {text('bankBranch', 'Cabang', { placeholder: 'KCP Cikarang' })}
            {text('npwp', 'NPWP', { inputMode: 'numeric', placeholder: '15 atau 16 digit' })}
            {text('pkpNumber', 'No. SP PKP')}
            <Field id="pkpDate" label="Tanggal SP PKP" error={errors.pkpDate?.message}>
              <Input id="pkpDate" type="date" {...form.register('pkpDate')} />
            </Field>
            {text('signerName', 'Penandatangan')}
            {text('signerTitle', 'Jabatan', { placeholder: 'Direktur' })}
            {text('documentCity', 'Kota di tanggal dokumen', { placeholder: 'Bekasi' })}
          </div>
        </Card>

        {data.canEdit ? (
          <FormActions
            dirty={isDirty}
            pending={save.isPending}
            saved={save.isSuccess}
            error={save.error?.message}
            onReset={() => form.reset()}
          />
        ) : null}
      </fieldset>
    </form>
  )
}
