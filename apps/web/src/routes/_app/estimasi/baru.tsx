import { type JobKind, jobKindLabel, jobKinds } from '@fabrikasi/core/costing'
import {
  type EstimateCreateData,
  type EstimateCreateInput,
  estimateCreateInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { FilePlus2, LayoutTemplate } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { Breadcrumb } from '@/components/breadcrumb'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { customersQuery } from '@/lib/customers'
import { estimateTemplatesQuery } from '@/lib/estimates'
import { requireCan } from '@/lib/me'
import { cn } from '@/lib/utils'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const Route = createFileRoute('/_app/estimasi/baru')({
  validateSearch: (search: Record<string, unknown>): { template?: string } =>
    typeof search.template === 'string' && uuid.test(search.template)
      ? { template: search.template }
      : {},
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'costing.edit'),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(estimateTemplatesQuery),
      queryClient.ensureQueryData(customersQuery),
    ]),
  component: NewEstimatePage,
})

function NewEstimatePage() {
  const { data: templates } = useSuspenseQuery(estimateTemplatesQuery)
  const { data: customers } = useSuspenseQuery(customersQuery)
  const { template } = Route.useSearch()
  const preset = templates.find((t) => t.id === template)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const form = useForm<EstimateCreateInput, unknown, EstimateCreateData>({
    resolver: zodResolver(estimateCreateInput),
    defaultValues: {
      name: '',
      kind: preset?.kind ?? 'canopy',
      customerId: '',
      templateId: preset?.id ?? '',
    },
  })
  const { errors } = form.formState
  const templateId = useWatch({ control: form.control, name: 'templateId' })

  const create = useMutation({
    mutationFn: async (json: EstimateCreateData) =>
      (await ok(client.api.estimates.$post({ json }))).json(),
    onSuccess: async (estimate) => {
      await queryClient.invalidateQueries({ queryKey: ['costing'] })
      await navigate({ to: '/estimasi/$id', params: { id: estimate.id } })
    },
  })

  const pick = (id: string, kind?: JobKind) => {
    form.setValue('templateId', id)
    if (kind) form.setValue('kind', kind)
  }

  return (
    <>
      <Breadcrumb items={[{ label: 'Estimasi HPP', to: '/estimasi' }, { label: 'Baru' }]} />
      <PageHeader title="Estimasi baru" />
      <form
        noValidate
        onSubmit={form.handleSubmit((data) => create.mutate(data))}
        className="grid gap-6"
      >
        {create.error ? (
          <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
            {create.error.message}
          </p>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>Pekerjaan</CardTitle>
          </CardHeader>
          <div className="grid gap-4 p-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <Field id="name" label="Nama pekerjaan" error={errors.name?.message}>
              <Input
                id="name"
                placeholder="Misal: Kanopi carport rumah Pak Andi"
                aria-invalid={!!errors.name}
                {...form.register('name')}
              />
            </Field>
            <Field id="kind" label="Jenis">
              <Select id="kind" {...form.register('kind')}>
                {jobKinds.map((k) => (
                  <option key={k} value={k}>
                    {jobKindLabel[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="customerId" label="Customer" hint="Boleh diisi nanti">
              <Select id="customerId" {...form.register('customerId')}>
                <option value="">— Belum ditentukan —</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Mulai dari</CardTitle>
          </CardHeader>
          <fieldset className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="sr-only">Template</legend>
            <Choice
              checked={!templateId}
              onSelect={() => pick('')}
              icon={<FilePlus2 aria-hidden="true" />}
              title="Kosong"
              detail="Isi baris material dan biaya sendiri."
            />
            {templates.map((t) => (
              <Choice
                key={t.id}
                checked={templateId === t.id}
                onSelect={() => pick(t.id, t.kind)}
                icon={<LayoutTemplate aria-hidden="true" />}
                title={t.name}
                detail={`${jobKindLabel[t.kind]} · ${t.lineCount} baris · overhead ${Number(t.overheadPercent)}%, untung ${Number(t.markupPercent)}%`}
              />
            ))}
          </fieldset>
          <p className="border-t border-divider px-5 py-3 text-[13px] text-faint">
            Harga material diambil dari katalog saat ini. Kelola template di tab{' '}
            <Link to="/estimasi/template" className="text-accent-foreground hover:underline">
              Template
            </Link>
            .
          </p>
        </Card>

        <div className="flex justify-end gap-2">
          <Link to="/estimasi" className={buttonVariants({ variant: 'ghost' })}>
            Batal
          </Link>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            {create.isPending ? 'Membuat…' : 'Buat estimasi'}
          </Button>
        </div>
      </form>
    </>
  )
}

function Choice({
  checked,
  onSelect,
  icon,
  title,
  detail,
}: {
  checked: boolean
  onSelect: () => void
  icon: React.ReactNode
  title: string
  detail: string
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-lg border p-3.5 transition-colors has-focus-visible:outline-3 has-focus-visible:outline-primary/15',
        checked ? 'border-primary bg-accent-tint/60' : 'border-border hover:bg-subtle',
      )}
    >
      <input
        type="radio"
        name="template"
        className="sr-only"
        checked={checked}
        onChange={onSelect}
      />
      <span
        className={cn(
          'flex size-9 flex-none items-center justify-center rounded-lg [&_svg]:size-[18px]',
          checked ? 'bg-primary text-primary-foreground' : 'bg-subtle text-muted-foreground',
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-[13px] text-muted-foreground">{detail}</span>
      </span>
    </label>
  )
}
