import {
  type DocumentLanguage,
  type DocumentSettings,
  type DocumentSettingsInput,
  type DocumentTemplate,
  documentLanguages,
  type PreviewDocument,
} from '@fabrikasi/core/schemas'
import { Eye } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { type UseFormRegisterReturn, type UseFormReturn, useWatch } from 'react-hook-form'
import { Field } from '@/components/form-field'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'

type Form = UseFormReturn<DocumentSettingsInput, unknown, DocumentSettings>

const templates: { value: DocumentTemplate; name: string; description: string }[] = [
  {
    value: 'klasik',
    name: 'Klasik',
    description: 'Format bawaan: kop di tengah, tabel bergaris tegas, angka 24,000,000.',
  },
  {
    value: 'simple',
    name: 'Simple',
    description:
      'Tata letak yang sama, garis tipis dan lebih lega. Label Inggris atau Indonesia, angka 24.000.000.',
  },
]

const swatches = [
  { name: 'Hitam', value: '#111827' },
  { name: 'Navy', value: '#1e3a8a' },
  { name: 'Biru', value: '#1d4ed8' },
  { name: 'Teal', value: '#0f766e' },
  { name: 'Hijau', value: '#15803d' },
  { name: 'Merah', value: '#b91c1c' },
]

const languageLabel: Record<DocumentLanguage, string> = {
  en: 'English',
  id: 'Bahasa Indonesia',
}

const previewDocs: { value: PreviewDocument; label: string; aspect: string }[] = [
  { value: 'quote', label: 'Penawaran', aspect: 'aspect-[612/792]' },
  { value: 'invoice', label: 'Invoice', aspect: 'aspect-[612/792]' },
  { value: 'receipt', label: 'Kwitansi', aspect: 'aspect-[595/420]' },
  { value: 'delivery', label: 'Surat jalan', aspect: 'aspect-[612/792]' },
  { value: 'bast', label: 'BAST', aspect: 'aspect-[612/792]' },
  { value: 'purchase', label: 'Purchase order', aspect: 'aspect-[612/792]' },
]

const hex = /^#[0-9a-f]{6}$/i

function previewUrl(
  doc: PreviewDocument,
  style: { template: string; color: string; language: string },
) {
  const query = new URLSearchParams({ doc, ...style })
  return `/api/settings/document-preview?${query}`
}

/**
 * The value once it has stopped changing for a moment, so dragging a colour doesn't
 * fetch every step. Pass a stable value (a primitive or a memoized object).
 */
function useSettled<T>(value: T, ms = 400) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** Template, accent colour and label language of every PDF, with a preview. */
export function DocumentStyleCard({ form }: { form: Form }) {
  const [previewDoc, setPreviewDoc] = useState<PreviewDocument>('quote')
  const sample = previewDocs.find((option) => option.value === previewDoc) ?? previewDocs[0]
  const [template = 'klasik', color = '#111827', language = 'en'] = useWatch({
    control: form.control,
    name: ['documentTemplate', 'documentColor', 'documentLanguage'],
  })
  const colorError = form.formState.errors.documentColor?.message
  // The preview keeps the last valid colour while one is being typed.
  const [validColor, setValidColor] = useState(color)
  useEffect(() => {
    if (hex.test(color)) setValidColor(color.toLowerCase())
  }, [color])
  // One object per change: a fresh object every render would restart the timer and
  // re-render the card every 400 ms for as long as the page is open.
  const current = useMemo(
    () => ({ template, color: validColor, language }),
    [template, validColor, language],
  )
  const style = useSettled(current)

  const setColor = (value: string) =>
    form.setValue('documentColor', value, { shouldDirty: true, shouldValidate: true })

  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Tampilan PDF</CardTitle>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Dipakai untuk semua PDF: penawaran, invoice, kwitansi, surat jalan, BAST dan PO, termasuk
          link penawaran ke customer.
        </p>
      </CardHeader>
      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid content-start gap-5">
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Template</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {templates.map((option) => (
                <TemplateOption
                  key={option.value}
                  checked={template === option.value}
                  name={option.name}
                  description={option.description}
                  thumb={<TemplateThumb template={option.value} accent={validColor} />}
                  value={option.value}
                  field={form.register('documentTemplate')}
                />
              ))}
            </div>
          </fieldset>

          {template === 'simple' ? (
            <>
              <fieldset className="grid gap-2">
                <legend className="mb-2 text-sm font-medium">Warna aksen</legend>
                <div className="flex flex-wrap items-center gap-2">
                  {swatches.map((swatch) => {
                    const selected = color.toLowerCase() === swatch.value
                    return (
                      <button
                        key={swatch.value}
                        type="button"
                        aria-pressed={selected}
                        aria-label={swatch.name}
                        title={swatch.name}
                        onClick={() => setColor(swatch.value)}
                        className={cn(
                          'size-8 rounded-full border-2 transition-shadow',
                          selected
                            ? 'border-background ring-2 ring-primary'
                            : 'border-background ring-1 ring-border hover:ring-faint',
                        )}
                        style={{ backgroundColor: swatch.value }}
                      />
                    )
                  })}
                  <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <input
                      type="color"
                      aria-label="Pilih warna lain"
                      value={validColor}
                      onChange={(e) => setColor(e.target.value)}
                      className="size-8 cursor-pointer rounded-full border border-border bg-transparent p-0.5"
                    />
                    <Input
                      id="documentColor"
                      aria-label="Kode warna"
                      aria-invalid={!!colorError}
                      className="h-8 w-24 font-mono text-[13px]"
                      {...form.register('documentColor')}
                    />
                  </label>
                </div>
                <p className={cn('text-[13px]', colorError ? 'text-destructive' : 'text-faint')}>
                  {colorError ?? 'Dipakai di garis bawah kop dan judul dokumen.'}
                </p>
              </fieldset>

              <Field
                id="documentLanguage"
                label="Bahasa label"
                hint="Judul, kolom tabel dan tanggal. Teks yang kamu tulis sendiri, seperti syarat dan item, dicetak apa adanya."
                className="max-w-sm"
              >
                <Select id="documentLanguage" {...form.register('documentLanguage')}>
                  {documentLanguages.map((value) => (
                    <option key={value} value={value}>
                      {languageLabel[value]}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          ) : null}

          <div className="flex flex-wrap items-end gap-2">
            <Field id="previewDoc" label="Lihat contoh" className="w-48">
              <Select
                id="previewDoc"
                value={previewDoc}
                onChange={(e) => setPreviewDoc(e.target.value as PreviewDocument)}
              >
                {previewDocs.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <a
              href={previewUrl(previewDoc, style)}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants()}
            >
              <Eye aria-hidden="true" />
              Buka PDF
            </a>
          </div>
        </div>

        <div className="hidden lg:block">
          <iframe
            title={`Contoh ${sample?.label.toLowerCase()}`}
            src={`${previewUrl(previewDoc, style)}#toolbar=0&navpanes=0&view=FitH`}
            className={cn('w-full rounded-lg border border-border bg-white', sample?.aspect)}
          />
          <p className="mt-2 text-center text-[12px] text-faint">
            Contoh dengan kop dan nomor kamu. Simpan untuk memakainya.
          </p>
        </div>
      </div>
    </Card>
  )
}

function TemplateOption({
  checked,
  name,
  description,
  thumb,
  value,
  field,
}: {
  checked: boolean
  name: string
  description: string
  thumb: ReactNode
  value: DocumentTemplate
  field: UseFormRegisterReturn<'documentTemplate'>
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-lg border p-3.5 transition-colors has-focus-visible:outline-3 has-focus-visible:outline-primary/15',
        checked ? 'border-primary bg-accent-tint/60' : 'border-border hover:bg-subtle',
      )}
    >
      <input type="radio" value={value} className="sr-only" {...field} />
      {thumb}
      <span className="min-w-0">
        <span className="block text-sm font-medium">{name}</span>
        <span className="mt-0.5 block text-[13px] text-muted-foreground">{description}</span>
      </span>
    </label>
  )
}

/** A tiny sketch of each template's first page. */
function TemplateThumb({ template, accent }: { template: DocumentTemplate; accent: string }) {
  const line = 'fill-muted-foreground/35'
  return (
    <svg
      viewBox="0 0 48 62"
      aria-hidden="true"
      className="h-[62px] w-12 flex-none rounded-[3px] border border-border bg-white"
    >
      {template === 'klasik' ? (
        <>
          <circle cx="9" cy="8" r="3.5" className="fill-muted-foreground/50" />
          <rect x="16" y="5" width="22" height="2.5" className="fill-muted-foreground/70" />
          <rect x="18" y="9.5" width="18" height="1.2" className={line} />
          <rect x="20" y="12" width="14" height="1.2" className={line} />
          <rect x="4" y="16" width="40" height="0.8" className="fill-muted-foreground/70" />
          <rect x="18" y="19.5" width="12" height="1.6" className="fill-muted-foreground/70" />
          <rect x="4" y="24" width="14" height="1.2" className={line} />
          <rect x="4" y="27" width="18" height="1.2" className={line} />
          <rect
            x="4.5"
            y="31.5"
            width="39"
            height="15"
            className="fill-none stroke-muted-foreground/80"
            strokeWidth="0.8"
          />
          <path
            d="M4.5 35.5h39M4.5 39.5h39M4.5 43.5h39M10 31.5v15M32 31.5v15"
            className="stroke-muted-foreground/80"
            strokeWidth="0.6"
          />
          <rect x="32" y="52" width="10" height="1.2" className={line} />
          <rect x="33" y="56" width="8" height="1.2" className="fill-muted-foreground/70" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="3.5" className="fill-muted-foreground/50" />
          <rect x="14" y="5.5" width="18" height="2.5" className="fill-muted-foreground/70" />
          <rect x="14" y="10" width="26" height="1.1" className={line} />
          <rect x="4" y="15" width="40" height="1" style={{ fill: accent }} />
          <rect x="4" y="19" width="14" height="2.2" style={{ fill: accent }} />
          <rect x="4" y="24" width="15" height="1.1" className={line} />
          <rect x="4" y="26.5" width="12" height="1.1" className={line} />
          <rect x="26" y="24" width="14" height="1.6" className="fill-muted-foreground/60" />
          <rect x="26" y="27" width="16" height="1.1" className={line} />
          <rect x="4" y="32" width="40" height="3.5" className="fill-muted-foreground/12" />
          <rect
            x="4.25"
            y="32.25"
            width="39.5"
            height="14"
            className="fill-none stroke-muted-foreground/30"
            strokeWidth="0.5"
          />
          <path
            d="M4 35.5h40M4 39h40M4 42.5h40M9.5 32v14.5M31 32v14.5"
            className="stroke-muted-foreground/30"
            strokeWidth="0.5"
          />
          <rect x="31" y="52" width="10" height="1.1" className={line} />
          <rect x="32" y="56" width="8" height="1.2" className="fill-muted-foreground/60" />
        </>
      )}
    </svg>
  )
}
