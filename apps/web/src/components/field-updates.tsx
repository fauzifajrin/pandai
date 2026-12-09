import { todayIn } from '@fabrikasi/core/numbering'
import {
  maxUpdatePhotos,
  type ProjectUpdateData,
  type ProjectUpdateInput,
  projectUpdateInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { fileUrl, PhotoUploads } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { authClient } from '@/lib/auth'
import { type ProjectUpdate, projectUpdatesQuery } from '@/lib/field'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

/** Percent done as a bar; empty track when nothing was reported yet. */
export function ProgressBar({
  percent,
  className,
}: {
  percent: number | null
  className?: string
}) {
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      aria-label="Progress pekerjaan"
      className={cn('h-2 overflow-hidden rounded-full bg-divider', className)}
    >
      <div
        className={cn('h-full rounded-full', percent === 100 ? 'bg-ok' : 'bg-primary')}
        style={{ width: `${percent ?? 0}%` }}
      />
    </div>
  )
}

const refreshKeys = [['field'], ['projects', 'list']]

/** The mandor's daily report: percent, work done, problems, crew size and photos. */
export function UpdateForm({
  projectId,
  lastPercent,
  onDone,
}: {
  projectId: string
  lastPercent: number | null
  onDone?: () => void
}) {
  const queryClient = useQueryClient()
  const [photos, setPhotos] = useState<{ id: string; name: string }[]>([])
  const blank: ProjectUpdateInput = {
    date: todayIn(),
    percent: '',
    workDone: '',
    issues: '',
    workers: '',
    photoIds: [],
  }
  const form = useForm<ProjectUpdateInput, unknown, ProjectUpdateData>({
    resolver: zodResolver(projectUpdateInput),
    defaultValues: blank,
  })
  const { errors } = form.formState
  const send = useMutation({
    mutationFn: async (json: ProjectUpdateData) =>
      (
        await ok(client.api.field.projects[':id'].updates.$post({ param: { id: projectId }, json }))
      ).json(),
    onSuccess: async (updates) => {
      queryClient.setQueryData(projectUpdatesQuery(projectId).queryKey, updates)
      await Promise.all(refreshKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })))
      form.reset({ ...blank, date: todayIn() })
      setPhotos([])
      onDone?.()
    },
  })

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((data) =>
        send.mutate({ ...data, photoIds: photos.map((p) => p.id) }),
      )}
      className="grid gap-4 p-5"
    >
      {send.error ? (
        <p role="alert" className="rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {send.error.message}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-[10rem_8rem_8rem]">
        <Field id="updateDate" label="Tanggal" error={errors.date?.message}>
          <Input id="updateDate" type="date" {...form.register('date')} />
        </Field>
        <Field
          id="updatePercent"
          label="Progress (%)"
          hint={lastPercent !== null ? `Terakhir ${lastPercent}%` : undefined}
          error={errors.percent?.message}
        >
          <Input
            id="updatePercent"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            placeholder={lastPercent !== null ? String(lastPercent) : '0–100'}
            aria-invalid={!!errors.percent}
            {...form.register('percent')}
          />
        </Field>
        <Field id="updateWorkers" label="Jumlah orang" error={errors.workers?.message}>
          <Input
            id="updateWorkers"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="mis. 4"
            aria-invalid={!!errors.workers}
            {...form.register('workers')}
          />
        </Field>
      </div>
      <Field id="updateWork" label="Pekerjaan hari ini" error={errors.workDone?.message}>
        <Textarea
          id="updateWork"
          rows={3}
          placeholder="mis. Las stringer tangga lantai 2, pasang 12 anak tangga"
          aria-invalid={!!errors.workDone}
          {...form.register('workDone')}
        />
      </Field>
      <Field
        id="updateIssues"
        label="Kendala"
        hint="Kalau diisi, kantor langsung dapat notifikasi."
        error={errors.issues?.message}
      >
        <Textarea
          id="updateIssues"
          rows={2}
          placeholder="mis. Material plat belum datang, hujan, akses ditutup"
          aria-invalid={!!errors.issues}
          {...form.register('issues')}
        />
      </Field>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-[13px] font-medium text-muted-foreground">
          Foto ({photos.length}/{maxUpdatePhotos})
        </legend>
        <PhotoUploads
          value={photos}
          onChange={setPhotos}
          max={maxUpdatePhotos}
          disabled={send.isPending}
        />
      </fieldset>
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={send.isPending}>
          {send.isPending ? 'Mengirim…' : 'Kirim laporan'}
        </Button>
      </div>
    </form>
  )
}

/** Reports newest first, with photos; the author or a project editor can remove one. */
export function UpdateFeed({
  projectId,
  updates,
  canReport,
  canManage,
  limit,
}: {
  projectId: string
  updates: ProjectUpdate[]
  canReport: boolean
  canManage: boolean
  limit?: number
}) {
  const queryClient = useQueryClient()
  const { data: session } = authClient.useSession()
  const me = session?.user.id
  const remove = useMutation({
    mutationFn: async (updateId: string) =>
      (
        await ok(
          client.api.field.projects[':id'].updates[':updateId'].$delete({
            param: { id: projectId, updateId },
          }),
        )
      ).json(),
    onSuccess: async (list) => {
      queryClient.setQueryData(projectUpdatesQuery(projectId).queryKey, list)
      await Promise.all(refreshKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })))
    },
  })
  const shown = limit ? updates.slice(0, limit) : updates

  return (
    <>
      {remove.error ? (
        <p role="alert" className="mx-5 mt-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {remove.error.message}
        </p>
      ) : null}
      <ol className="divide-y divide-divider">
        {shown.map((u) => (
          <li key={u.id} className="grid gap-2 px-5 py-4">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
              <span className="font-medium">{formatDate(u.date)}</span>
              <span className="text-faint">· {u.actorName}</span>
              {u.workers !== null ? (
                <span className="inline-flex items-center gap-1 text-faint">
                  · <Users className="size-3.5" aria-hidden="true" />
                  {u.workers} orang
                </span>
              ) : null}
              {u.percent !== null ? (
                <span className="ml-auto text-sm font-semibold tabular-nums">{u.percent}%</span>
              ) : null}
            </div>
            {u.workDone ? (
              <p className="text-sm whitespace-pre-line text-ink-2">{u.workDone}</p>
            ) : null}
            {u.issues ? (
              <p className="flex gap-2 rounded-lg bg-warn-bg px-3 py-2 text-sm text-warn">
                <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
                <span className="whitespace-pre-line">{u.issues}</span>
              </p>
            ) : null}
            {u.photos.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {u.photos.map((p) => (
                  <li key={p.id}>
                    <a href={fileUrl(p.id)} target="_blank" rel="noreferrer">
                      <img
                        src={fileUrl(p.id)}
                        alt={p.name}
                        loading="lazy"
                        className="size-20 rounded-lg border border-border object-cover hover:opacity-90"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
            {canReport && (canManage || u.userId === me) ? (
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm('Hapus laporan ini?')) remove.mutate(u.id)
                  }}
                  className="-ml-2.5 text-faint"
                >
                  <Trash2 aria-hidden="true" />
                  Hapus
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </>
  )
}
