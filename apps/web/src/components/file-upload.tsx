import { type FileKind, uploadProblem, uploadRules } from '@fabrikasi/core/uploads'
import { useMutation } from '@tanstack/react-query'
import { Camera, FileText, ImagePlus, Paperclip, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { cn } from '@/lib/utils'

export type UploadedFile = { id: string; name: string; contentType: string; size: number }

export const fileUrl = (id: string) => `/api/files/${id}`

/**
 * Kinds that are usually phone photos, shrunk before upload to save data and
 * storage, with their longest side. Website photos fill a screen, so they stay bigger.
 */
const photoSides: Partial<Record<FileKind, number>> = {
  receipt: 1600,
  attachment: 1600,
  website: 2400,
}

/**
 * A phone photo resized to at most `maxSide` px as JPEG; other files and small images pass through.
 * Other image types the browser can decode (HEIC on iPhone) are converted whatever their size.
 */
async function shrinkPhoto(file: File, maxSide = 1600): Promise<File> {
  const common = /^image\/(jpeg|png|webp)$/.test(file.type)
  if (!file.type.startsWith('image/') || (common && file.size < 600 * 1024)) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82),
    )
    if (!blob || (common && blob.size >= file.size)) return file
    return new File([blob], `${file.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' })
  } catch {
    return file
  }
}

/** Uploads one file of a kind, shrinking photos; checks type and size in the browser first. */
export async function uploadFile(kind: FileKind, picked: File): Promise<UploadedFile> {
  const side = photoSides[kind]
  const file = side ? await shrinkPhoto(picked, side) : picked
  const problem = uploadProblem(kind, { type: file.type, size: file.size })
  if (problem) throw new Error(problem)
  return (await ok(client.api.files.$post({ form: { file, kind } }))).json()
}

function useUpload(kind: FileKind, onUploaded: (file: UploadedFile) => void) {
  return useMutation({
    mutationFn: (picked: File) => uploadFile(kind, picked),
    onSuccess: onUploaded,
  })
}

/** Hidden file input opened by a button. */
function Picker({
  kind,
  accept,
  disabled,
  onPick,
  children,
}: {
  kind: FileKind
  /** Narrower than the kind allows, e.g. only images for a website photo. */
  accept?: string
  disabled?: boolean
  onPick: (file: File) => void
  children: (open: () => void) => React.ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept ?? uploadRules[kind].types.join(',')}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPick(file)
        }}
      />
      {children(() => input.current?.click())}
    </>
  )
}

/** An image (logo, signature, stamp) with a preview, replace and remove. */
export function ImageUpload({
  kind,
  label,
  hint,
  value,
  onChange,
  disabled,
  cover,
}: {
  kind: FileKind
  /** Fill the preview (a photo) instead of fitting it (a logo). */
  cover?: boolean
  label: string
  hint?: string
  value: string | null
  onChange: (id: string | null) => void
  disabled?: boolean
}) {
  const upload = useUpload(kind, (file) => onChange(file.id))
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[13px] font-medium text-muted-foreground">{label}</legend>
      <div className="flex items-center gap-3">
        <div className="flex size-20 flex-none items-center justify-center overflow-hidden rounded-lg border border-dashed border-input bg-subtle">
          {value ? (
            <img
              src={fileUrl(value)}
              alt={label}
              className={
                cover ? 'size-full object-cover' : 'max-h-full max-w-full object-contain p-1.5'
              }
            />
          ) : (
            <ImagePlus className="size-6 text-faint" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-col items-start gap-1">
          <Picker
            kind={kind}
            accept={cover ? 'image/*' : undefined}
            disabled={disabled}
            onPick={(f) => upload.mutate(f)}
          >
            {(open) => (
              <Button size="sm" disabled={disabled || upload.isPending} onClick={open}>
                <Upload aria-hidden="true" />
                {upload.isPending ? 'Mengunggah…' : value ? 'Ganti' : 'Unggah'}
              </Button>
            )}
          </Picker>
          {value ? (
            <Button
              size="sm"
              variant="danger"
              disabled={disabled || upload.isPending}
              onClick={() => onChange(null)}
            >
              <Trash2 aria-hidden="true" />
              Hapus
            </Button>
          ) : null}
        </div>
      </div>
      {upload.error ? (
        <p role="alert" className="mt-1.5 text-[13px] text-err">
          {upload.error.message}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[13px] text-faint">{hint}</p>
      ) : null}
    </fieldset>
  )
}

/** A document attachment (PO, receipt): file name link, replace and remove. */
export function FileAttachment({
  kind,
  value,
  onChange,
  emptyLabel,
  disabled,
  className,
}: {
  kind: FileKind
  value: Pick<UploadedFile, 'id' | 'name'> | null
  onChange: (file: UploadedFile | null) => void
  emptyLabel: string
  disabled?: boolean
  className?: string
}) {
  const upload = useUpload(kind, onChange)
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Picker kind={kind} disabled={disabled} onPick={(f) => upload.mutate(f)}>
        {(open) =>
          value ? (
            <div className="flex min-h-9 items-center gap-2 rounded-lg border border-input bg-card px-3">
              <FileText className="size-4 flex-none text-faint" aria-hidden="true" />
              <a
                href={fileUrl(value.id)}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 flex-1 truncate text-sm font-medium text-accent-foreground hover:underline"
              >
                {value.name}
              </a>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || upload.isPending}
                onClick={open}
              >
                {upload.isPending ? 'Mengunggah…' : 'Ganti'}
              </Button>
              <Button
                size="icon"
                variant="danger"
                aria-label="Hapus lampiran"
                disabled={disabled || upload.isPending}
                onClick={() => onChange(null)}
              >
                <Trash2 />
              </Button>
            </div>
          ) : (
            <Button
              className="justify-self-start"
              disabled={disabled || upload.isPending}
              onClick={open}
            >
              <Paperclip aria-hidden="true" />
              {upload.isPending ? 'Mengunggah…' : emptyLabel}
            </Button>
          )
        }
      </Picker>
      {upload.error ? (
        <p role="alert" className="text-[13px] text-err">
          {upload.error.message}
        </p>
      ) : null}
    </div>
  )
}

type Photo = Pick<UploadedFile, 'id' | 'name'>

/** Several phone photos (progress reports): pick many at once, thumbnails, remove. */
export function PhotoUploads({
  value,
  onChange,
  max,
  disabled,
}: {
  value: Photo[]
  onChange: (photos: Photo[]) => void
  max: number
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const upload = useMutation({
    mutationFn: async (picked: File[]) => {
      const room = max - value.length
      const list = picked.slice(0, room)
      const added: UploadedFile[] = []
      setProgress({ done: 0, total: list.length })
      try {
        for (const original of list) {
          if (!original.type.startsWith('image/')) throw new Error(`${original.name} bukan foto`)
          const file = await shrinkPhoto(original)
          const problem = uploadProblem('attachment', { type: file.type, size: file.size })
          if (problem) throw new Error(problem)
          const res = await ok(client.api.files.$post({ form: { file, kind: 'attachment' } }))
          added.push(await res.json())
          setProgress({ done: added.length, total: list.length })
        }
      } finally {
        setProgress(null)
        if (added.length > 0) onChange([...value, ...added])
      }
      if (picked.length > room) throw new Error(`Maksimal ${max} foto per laporan`)
    },
  })
  const busy = disabled || upload.isPending
  return (
    <div className="grid gap-2">
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept="image/*"
        disabled={busy}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length > 0) upload.mutate(files)
        }}
      />
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {value.map((photo) => (
          <li key={photo.id} className="relative aspect-square">
            <img
              src={fileUrl(photo.id)}
              alt={photo.name}
              className="size-full rounded-lg border border-border object-cover"
            />
            <button
              type="button"
              aria-label={`Hapus foto ${photo.name}`}
              disabled={busy}
              onClick={() => onChange(value.filter((p) => p.id !== photo.id))}
              className="absolute top-1 right-1 grid size-6 cursor-pointer place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </li>
        ))}
        {value.length < max ? (
          <li className="aspect-square">
            <button
              type="button"
              disabled={busy}
              onClick={() => input.current?.click()}
              className="flex size-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-input bg-subtle text-xs font-medium text-muted-foreground hover:border-primary hover:text-foreground disabled:cursor-default disabled:opacity-60"
            >
              <Camera className="size-5" aria-hidden="true" />
              {progress ? `${progress.done}/${progress.total}` : 'Foto'}
            </button>
          </li>
        ) : null}
      </ul>
      {upload.error ? (
        <p role="alert" className="text-[13px] text-err">
          {upload.error.message}
        </p>
      ) : null}
    </div>
  )
}
