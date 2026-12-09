import { type LeadData, type LeadInput, leadInput, leadSources } from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { leadSourceLabel } from '@/lib/leads'
import { teamQuery } from '@/lib/team'

export const emptyLead: LeadInput = {
  name: '',
  company: '',
  phone: '',
  email: '',
  location: '',
  jobType: '',
  quantity: '',
  description: '',
  estimatedValue: '',
  source: 'whatsapp',
  followUpOn: '',
  assignedTo: '',
}

/** Create or edit a lead. */
export function LeadForm({
  defaultValues,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  defaultValues: LeadInput
  submitLabel: string
  pending: boolean
  error?: string
  onSubmit: (data: LeadData) => void
  onCancel: () => void
}) {
  const team = useQuery(teamQuery)
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LeadInput, unknown, LeadData>({
    resolver: zodResolver(leadInput),
    defaultValues,
  })
  const e = (k: keyof LeadInput) => errors[k]?.message

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid gap-5 px-5 py-5" noValidate>
      <Grid>
        <Field id="lead-name" label="Nama" error={e('name')}>
          <Input id="lead-name" autoComplete="off" {...register('name')} />
        </Field>
        <Field id="lead-company" label="Perusahaan" hint="Kosongkan untuk perorangan">
          <Input id="lead-company" autoComplete="off" {...register('company')} />
        </Field>
        <Field id="lead-phone" label="No. WhatsApp / telepon" error={e('phone')}>
          <Input id="lead-phone" inputMode="tel" {...register('phone')} />
        </Field>
        <Field id="lead-email" label="Email" error={e('email')}>
          <Input id="lead-email" type="email" {...register('email')} />
        </Field>
      </Grid>
      <Grid>
        <Field id="lead-job" label="Kebutuhan" hint="Mis. railing SUS 304, tangga WWTP">
          <Input id="lead-job" {...register('jobType')} />
        </Field>
        <Field id="lead-qty" label="Ukuran / jumlah" hint="Perkiraan dari calon pelanggan">
          <Input id="lead-qty" {...register('quantity')} />
        </Field>
        <Field id="lead-location" label="Lokasi proyek">
          <Input id="lead-location" {...register('location')} />
        </Field>
        <Field
          id="lead-value"
          label="Perkiraan nilai (Rp)"
          hint="Opsional, untuk melihat nilai pipeline"
          error={e('estimatedValue')}
        >
          <Input id="lead-value" inputMode="decimal" {...register('estimatedValue')} />
        </Field>
      </Grid>
      <Field id="lead-desc" label="Catatan kebutuhan">
        <Textarea id="lead-desc" rows={3} {...register('description')} />
      </Field>
      <Grid>
        <Field id="lead-source" label="Sumber">
          <Select id="lead-source" {...register('source')}>
            {leadSources.map((s) => (
              <option key={s} value={s}>
                {leadSourceLabel[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="lead-assignee" label="Penanggung jawab">
          <Select id="lead-assignee" {...register('assignedTo')}>
            <option value="">Belum ada</option>
            {team.data?.members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="lead-follow" label="Follow-up berikutnya" error={e('followUpOn')}>
          <Input id="lead-follow" type="date" {...register('followUpOn')} />
        </Field>
      </Grid>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {error ? (
          <p role="alert" className="mr-auto text-sm text-err">
            {error}
          </p>
        ) : null}
        <Button variant="ghost" onClick={onCancel} disabled={pending}>
          Batal
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Menyimpan…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
}
