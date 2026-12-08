import { type FileKind, uploadProblem, uploadRules } from '@fabrikasi/core/uploads'
import { useMutation } from '@tanstack/react-query'
import { FileText, ImagePlus, Paperclip, Trash2, Upload } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { client, ok } from '@/lib/api'
import { cn } from '@/lib/utils'

export type UploadedFile = { id: string; name: string; contentType: string; size: number }

export const fileUrl = (id: string) => `/api/files/${id}`

/** Kinds that are usually phone photos, shrunk before upload to save data and storage. */
const photoKinds: FileKind[] = ['receipt', 'attachment']

/** A phone photo resized to at most 1600px as JPEG; other files and small images pass through. */
async function shrinkPhoto(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600 * 1024) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82),
    )
    if (!blob || blob.size >= file.size) return file
    return new File([blob], `${file.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' })
  } catch {
    return file
  }
}

/** Uploads one file of a kind; checks type and size in the browser first. */
function useUpload(kind: FileKind, onUploaded: (file: UploadedFile) => void) {
  return useMutation({
    mutationFn: async (picked: File) => {
      const file = photoKinds.includes(kind) ? await shrinkPhoto(picked) : picked
      const problem = uploadProblem(kind, { type: file.type, size: file.size })
      if (problem) throw new Error(problem)
      return (await ok(client.api.files.$post({ form: { file, kind } }))).json()
    },
    onSuccess: onUploaded,
  })
}

/** Hidden file input opened by a button. */
function Picker({
  kind,
  disabled,
  onPick,
  children,
}: {
  kind: FileKind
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
        accept={uploadRules[kind].types.join(',')}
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
}: {
  kind: FileKind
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
              className="max-h-full max-w-full object-contain p-1.5"
            />
          ) : (
            <ImagePlus className="size-6 text-faint" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-col items-start gap-1">
          <Picker kind={kind} disabled={disabled} onPick={(f) => upload.mutate(f)}>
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
              variant="ghost"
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
                variant="ghost"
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
