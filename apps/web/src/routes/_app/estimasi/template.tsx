import { type JobKind, jobKindLabel, jobKinds } from '@fabrikasi/core/costing'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { LayoutTemplate, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { EstimateTabs } from '@/components/estimate-tabs'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { estimateTemplatesQuery, roundingLabel, type TemplateList } from '@/lib/estimates'
import { requireCan, useCan } from '@/lib/me'

export const Route = createFileRoute('/_app/estimasi/template')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'costing.view'),
  loader: ({ context }) => context.queryClient.ensureQueryData(estimateTemplatesQuery),
  component: TemplatesPage,
})

type Template = TemplateList[number]

function TemplatesPage() {
  const { data } = useSuspenseQuery(estimateTemplatesQuery)
  const can = useCan()
  const canEdit = can('costing.edit')
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <>
      <PageHeader
        title="Estimasi HPP"
        description="Template menyimpan baris biaya, overhead, dan keuntungan per jenis pekerjaan. Simpan dari halaman estimasi."
      />
      <EstimateTabs />
      {data.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          Belum ada template. Buka estimasi lalu pilih "Simpan jadi template".
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-divider">
            {data.map((t) =>
              editing === t.id ? (
                <li key={t.id} className="bg-subtle/60">
                  <TemplateForm template={t} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <span className="flex size-9 flex-none items-center justify-center rounded-lg bg-accent-tint text-accent-foreground [&_svg]:size-[18px]">
                    <LayoutTemplate aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="truncate text-sm font-medium">{t.name}</div>
                    <div className="truncate text-[13px] text-muted-foreground">
                      {jobKindLabel[t.kind]} · {t.lineCount} baris · overhead{' '}
                      {Number(t.overheadPercent)}% · untung {Number(t.markupPercent)}% ·{' '}
                      {roundingLabel(t.roundingStep).toLowerCase()}
                      {t.code ? ' · bawaan' : ''}
                    </div>
                  </div>
                  {canEdit ? (
                    <>
                      <Link
                        to="/estimasi/baru"
                        search={{ template: t.id }}
                        className={buttonVariants({ size: 'sm' })}
                      >
                        Pakai
                      </Link>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Ubah ${t.name}`}
                        title="Ubah"
                        onClick={() => setEditing(t.id)}
                      >
                        <Pencil />
                      </Button>
                    </>
                  ) : null}
                </li>
              ),
            )}
          </ul>
        </Card>
      )}
    </>
  )
}

function TemplateForm({ template, onDone }: { template: Template; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(template.name)
  const idPrefix = `template-${template.id}`
  const [kind, setKind] = useState<JobKind>(template.kind)
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ['costing', 'templates'] })
    onDone()
  }
  const save = useMutation({
    mutationFn: async () =>
      (
        await ok(
          client.api['estimate-templates'][':id'].$put({
            param: { id: template.id },
            json: { name, kind },
          }),
        )
      ).json(),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: async () =>
      ok(client.api['estimate-templates'][':id'].$delete({ param: { id: template.id } })),
    onSuccess: done,
  })
  return (
    <form
      className="flex flex-wrap items-end gap-3 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) save.mutate()
      }}
    >
      <Field id={`${idPrefix}-name`} label="Nama template" className="min-w-0 flex-1 basis-60">
        <Input
          id={`${idPrefix}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </Field>
      <Field id={`${idPrefix}-kind`} label="Jenis">
        <Select
          id={`${idPrefix}-kind`}
          value={kind}
          onChange={(e) => setKind(e.target.value as JobKind)}
        >
          {jobKinds.map((k) => (
            <option key={k} value={k}>
              {jobKindLabel[k]}
            </option>
          ))}
        </Select>
      </Field>
      <Button
        variant="ghost"
        className="text-err hover:text-err"
        disabled={remove.isPending}
        onClick={() => {
          if (window.confirm(`Hapus template ${template.name}?`)) remove.mutate()
        }}
      >
        <Trash2 aria-hidden="true" />
        Hapus
      </Button>
      <Button onClick={onDone}>Batal</Button>
      <Button type="submit" variant="primary" disabled={save.isPending || !name.trim()}>
        {save.isPending ? 'Menyimpan…' : 'Simpan'}
      </Button>
      {save.error || remove.error ? (
        <p role="alert" className="w-full text-sm text-err">
          {save.error?.message ?? remove.error?.message}
        </p>
      ) : null}
    </form>
  )
}
