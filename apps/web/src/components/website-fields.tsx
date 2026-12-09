// Inputs for the website editor: tag chips, sortable lists, and photo pickers
// that take photos from field reports or new uploads.
import { useMutation } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Film,
  ImagePlus,
  Images,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { fileUrl, uploadFile } from '@/components/file-upload'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { SourceProject } from '@/lib/website'

/** Short phrases as removable chips; Enter or a comma adds one. */
export function ChipsInput({
  id,
  value,
  onChange,
  max,
  maxLength,
  placeholder,
}: {
  id: string
  value: string[]
  onChange: (value: string[]) => void
  max: number
  maxLength: number
  placeholder?: string
}) {
  const [text, setText] = useState('')
  const add = () => {
    const parts = text
      .split(',')
      .map((p) => p.trim().slice(0, maxLength))
      .filter((p) => p && !value.includes(p))
    if (parts.length) onChange([...value, ...parts].slice(0, max))
    setText('')
  }
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card px-2 py-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
      {value.map((chip) => (
        <span
          key={chip}
          className="inline-flex h-6 items-center gap-1 rounded-md bg-subtle pr-1 pl-2 text-[13px]"
        >
          {chip}
          <button
            type="button"
            aria-label={`Hapus ${chip}`}
            onClick={() => onChange(value.filter((v) => v !== chip))}
            className="grid size-4 cursor-pointer place-items-center rounded text-faint hover:bg-hover hover:text-foreground"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      {value.length < max ? (
        <input
          id={id}
          value={text}
          maxLength={maxLength * 3}
          placeholder={value.length ? '' : placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add()
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1))
            }
          }}
          onBlur={add}
          className="h-6 min-w-[120px] flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
        />
      ) : null}
    </div>
  )
}

/** Fixed-length list of short lines, e.g. the three checks under the headline. */
export function LinesInput({
  id,
  value,
  onChange,
  count,
  maxLength,
  placeholders,
}: {
  id: string
  value: string[]
  onChange: (value: string[]) => void
  count: number
  maxLength: number
  placeholders: string[]
}) {
  const lines = Array.from({ length: count }, (_, i) => value[i] ?? '')
  return (
    <div className="grid gap-2">
      {lines.map((line, i) => (
        <Input
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots
          key={i}
          id={i === 0 ? id : undefined}
          aria-label={`Baris ${i + 1}`}
          value={line}
          maxLength={maxLength}
          placeholder={placeholders[i]}
          onChange={(e) => {
            const next = [...lines]
            next[i] = e.target.value
            onChange(next)
          }}
        />
      ))}
    </div>
  )
}

/** Items that can be added, removed and moved up or down. */
export function ListEditor<T>({
  items,
  onChange,
  max,
  addLabel,
  make,
  render,
  title,
}: {
  items: T[]
  onChange: (items: T[]) => void
  max: number
  addLabel: string
  make: () => T
  title: (item: T, index: number) => string
  render: (item: T, update: (item: T) => void, index: number) => ReactNode
}) {
  const move = (from: number, to: number) => {
    const next = [...items]
    const [item] = next.splice(from, 1)
    if (item !== undefined) next.splice(to, 0, item)
    onChange(next)
  }
  return (
    <div className="grid grid-cols-1 gap-3">
      {items.map((item, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: items have no id; order is the identity
          key={i}
          className="rounded-lg border border-border bg-subtle/60"
        >
          <div className="flex items-center gap-1 border-b border-divider py-1.5 pr-1.5 pl-3">
            <span className="mr-auto min-w-0 truncate text-[13px] font-semibold">
              {i + 1}. {title(item, i)}
            </span>
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Naikkan"
              disabled={i === 0}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Turunkan"
              disabled={i === items.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-7 hover:text-err"
              aria-label="Hapus"
              onClick={() => onChange(items.filter((_, j) => j !== i))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
          <div className="p-3">
            {render(item, (updated) => onChange(items.map((x, j) => (j === i ? updated : x))), i)}
          </div>
        </div>
      ))}
      {items.length < max ? (
        <Button className="justify-self-start" onClick={() => onChange([...items, make()])}>
          <Plus aria-hidden="true" />
          {addLabel}
        </Button>
      ) : (
        <p className="text-[13px] text-faint">Maksimal {max}.</p>
      )}
    </div>
  )
}

function useWebsiteUpload(onDone: (ids: string[]) => void) {
  const [progress, setProgress] = useState<string | null>(null)
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const ids: string[] = []
      try {
        for (const [i, file] of files.entries()) {
          setProgress(files.length > 1 ? `${i + 1}/${files.length}` : 'Mengunggah…')
          ids.push((await uploadFile('website', file)).id)
        }
      } finally {
        setProgress(null)
        if (ids.length) onDone(ids)
      }
    },
  })
  return { upload, progress }
}

/** Photos from field reports, grouped by project, to pick from. */
function FieldPhotoPicker({
  projects,
  selected,
  onToggle,
  limitTo,
}: {
  projects: SourceProject[]
  selected: string[]
  onToggle: (id: string) => void
  limitTo?: string | null
}) {
  const withPhotos = projects.filter((p) => p.photoIds.length > 0 && (!limitTo || p.id === limitTo))
  if (withPhotos.length === 0) {
    return (
      <p className="rounded-lg bg-subtle px-3 py-4 text-center text-[13px] text-muted-foreground">
        Belum ada foto dari laporan lapangan{limitTo ? ' proyek ini' : ''}. Unggah foto baru, atau
        minta mandor lapor progress dengan foto.
      </p>
    )
  }
  return (
    <div className="grid max-h-[50dvh] gap-4 overflow-y-auto pr-1">
      {withPhotos.map((p) => (
        <div key={p.id}>
          <p className="mb-1.5 text-[13px] font-semibold">
            {p.number} · {p.name}
            <span className="font-normal text-muted-foreground"> — {p.customerName}</span>
          </p>
          <ul className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
            {p.photoIds.map((id) => {
              const on = selected.includes(id)
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={on ? 'Batalkan pilihan foto' : 'Pilih foto'}
                    onClick={() => onToggle(id)}
                    className={cn(
                      'relative block aspect-square w-full cursor-pointer overflow-hidden rounded-md border-2',
                      on ? 'border-primary' : 'border-transparent hover:border-input',
                    )}
                  >
                    <img
                      src={fileUrl(id)}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover"
                    />
                    {on ? (
                      <span className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-3" aria-hidden="true" />
                      </span>
                    ) : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** A native modal: Escape and the close button dismiss it. */
function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    else if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[min(720px,calc(100vw-24px))] rounded-card border border-border bg-card p-0 text-foreground shadow-card backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b border-divider px-5 py-3">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <Button size="icon" variant="ghost" aria-label="Tutup" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="p-5">{open ? children : null}</div>
    </dialog>
  )
}

/** One photo: upload a new one or take one from a field report. */
export function PhotoSlot({
  label,
  value,
  onChange,
  projects,
  hint,
}: {
  label: string
  value: string | null
  onChange: (id: string | null) => void
  projects: SourceProject[]
  hint?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [picking, setPicking] = useState(false)
  const { upload, progress } = useWebsiteUpload((ids) => onChange(ids[0] ?? null))
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[13px] font-medium text-muted-foreground">{label}</legend>
      <div className="flex items-center gap-3">
        <div className="flex aspect-[4/3] w-28 flex-none items-center justify-center overflow-hidden rounded-lg border border-dashed border-input bg-subtle">
          {value ? (
            <img src={fileUrl(value)} alt={label} className="size-full object-cover" />
          ) : (
            <ImagePlus className="size-6 text-faint" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-col items-start gap-1">
          <input
            ref={input}
            type="file"
            hidden
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) upload.mutate([file])
            }}
          />
          <div className="flex flex-wrap gap-1">
            <Button size="sm" disabled={upload.isPending} onClick={() => input.current?.click()}>
              <Upload aria-hidden="true" />
              {progress ?? (value ? 'Ganti' : 'Unggah')}
            </Button>
            <Button size="sm" onClick={() => setPicking(true)}>
              <Images aria-hidden="true" />
              Dari lapangan
            </Button>
          </div>
          {value ? (
            <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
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
      <Modal open={picking} onClose={() => setPicking(false)} title={`${label}: foto lapangan`}>
        <FieldPhotoPicker
          projects={projects}
          selected={value ? [value] : []}
          onToggle={(id) => {
            onChange(id)
            setPicking(false)
          }}
        />
      </Modal>
    </fieldset>
  )
}

/** Several photos in order; the first is the main one. */
export function PhotoList({
  value,
  onChange,
  max,
  projects,
  projectId,
}: {
  value: string[]
  onChange: (ids: string[]) => void
  max: number
  projects: SourceProject[]
  /** Offer this project's field photos first. */
  projectId: string | null
}) {
  const input = useRef<HTMLInputElement>(null)
  const [picking, setPicking] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const { upload, progress } = useWebsiteUpload((ids) => onChange([...value, ...ids].slice(0, max)))
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id].slice(0, max))
  return (
    <div className="grid gap-2">
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {value.map((id, i) => (
          <li key={id} className="relative aspect-square">
            <img
              src={fileUrl(id)}
              alt={`Foto ${i + 1}`}
              className="size-full rounded-lg border border-border object-cover"
            />
            {i === 0 ? (
              <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white">
                Utama
              </span>
            ) : (
              <button
                type="button"
                aria-label={`Jadikan foto ${i + 1} foto utama`}
                onClick={() => onChange([id, ...value.filter((v) => v !== id)])}
                className="absolute bottom-1 left-1 cursor-pointer rounded bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white hover:bg-black/80"
              >
                Utamakan
              </button>
            )}
            <button
              type="button"
              aria-label={`Hapus foto ${i + 1}`}
              onClick={() => onChange(value.filter((v) => v !== id))}
              className="absolute top-1 right-1 grid size-6 cursor-pointer place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {value.length < max ? (
        <div className="flex flex-wrap gap-1.5">
          <input
            ref={input}
            type="file"
            hidden
            multiple
            accept="image/*"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])].slice(0, max - value.length)
              e.target.value = ''
              if (files.length) upload.mutate(files)
            }}
          />
          <Button size="sm" onClick={() => setPicking(true)}>
            <Images aria-hidden="true" />
            Pilih foto lapangan
          </Button>
          <Button size="sm" disabled={upload.isPending} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" />
            {progress ?? 'Unggah foto'}
          </Button>
        </div>
      ) : (
        <p className="text-[13px] text-faint">Maksimal {max} foto.</p>
      )}
      {upload.error ? (
        <p role="alert" className="text-[13px] text-err">
          {upload.error.message}
        </p>
      ) : null}
      <Modal open={picking} onClose={() => setPicking(false)} title="Pilih foto lapangan">
        <div className="grid gap-3">
          <FieldPhotoPicker
            projects={projects}
            selected={value}
            onToggle={toggle}
            limitTo={projectId && !showAll ? projectId : null}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {projectId ? (
              <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Hanya proyek ini' : 'Foto proyek lain'}
              </Button>
            ) : (
              <span />
            )}
            <Button variant="primary" onClick={() => setPicking(false)}>
              Selesai ({value.length}/{max})
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

/** A short MP4 clip from a phone. */
export function VideoSlot({
  value,
  onChange,
}: {
  value: string | null
  onChange: (id: string | null) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const { upload, progress } = useWebsiteUpload((ids) => onChange(ids[0] ?? null))
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[13px] font-medium text-muted-foreground">
        Video pendek (opsional)
      </legend>
      <div className="flex items-center gap-3">
        <div className="flex aspect-[9/14] w-20 flex-none items-center justify-center overflow-hidden rounded-lg border border-dashed border-input bg-subtle">
          {value ? (
            <video
              src={fileUrl(value)}
              muted
              loop
              autoPlay
              playsInline
              className="size-full object-cover"
            />
          ) : (
            <Film className="size-6 text-faint" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-col items-start gap-1">
          <input
            ref={input}
            type="file"
            hidden
            accept="video/mp4"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) upload.mutate([file])
            }}
          />
          <Button size="sm" disabled={upload.isPending} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" />
            {progress ?? (value ? 'Ganti' : 'Unggah MP4')}
          </Button>
          {value ? (
            <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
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
      ) : (
        <p className="mt-1.5 text-[13px] text-faint">
          Rekaman HP tegak, 5–15 detik, maksimal 25 MB. Diputar tanpa suara di pojok foto utama.
        </p>
      )}
    </fieldset>
  )
}
