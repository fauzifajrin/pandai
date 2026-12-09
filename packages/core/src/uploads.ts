// Upload rules shared by the API (enforced) and the web app (checked before upload).
// Browser-safe: no database imports.

export const fileKinds = [
  'logo',
  'signature',
  'stamp',
  'po',
  'receipt',
  'withholding_slip',
  'signed_document',
  'attachment',
  'website',
] as const
export type FileKind = (typeof fileKinds)[number]

const images = ['image/png', 'image/jpeg', 'image/webp']
const documents = [...images, 'application/pdf']
/** Short phone clips for the website. MP4 plays everywhere, including iPhones. */
const media = [...images, 'video/mp4']
const MB = 1024 * 1024

export const uploadRules: Record<FileKind, { types: string[]; maxBytes: number }> = {
  logo: { types: images, maxBytes: 2 * MB },
  signature: { types: images, maxBytes: 2 * MB },
  stamp: { types: images, maxBytes: 2 * MB },
  po: { types: documents, maxBytes: 10 * MB },
  receipt: { types: documents, maxBytes: 10 * MB },
  withholding_slip: { types: documents, maxBytes: 10 * MB },
  signed_document: { types: documents, maxBytes: 10 * MB },
  attachment: { types: documents, maxBytes: 10 * MB },
  website: { types: media, maxBytes: 25 * MB },
}

/** The largest upload of any kind, for the request body limit. */
export const maxUploadBytes = Math.max(...Object.values(uploadRules).map((r) => r.maxBytes))

export const fileExtension: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'video/mp4': '.mp4',
}

/** The real type from the first bytes, so a renamed file can't pass as another type. */
export function sniffType(bytes: Uint8Array): string | null {
  const at = (offset: number, ...values: number[]) =>
    values.every((v, i) => bytes[offset + i] === v)
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf'
  // ISO media: a box size, then `ftyp` and a brand. HEIC and QuickTime share the
  // box, so only MP4-family brands count.
  if (at(4, 0x66, 0x74, 0x79, 0x70)) {
    const brand = String.fromCharCode(...bytes.slice(8, 12))
    if (['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'dash', 'M4V '].includes(brand)) return 'video/mp4'
  }
  return null
}

const typeLabel = (types: string[]) =>
  types.includes('video/mp4')
    ? 'JPG, PNG, WEBP atau video MP4'
    : types.includes('application/pdf')
      ? 'PDF, JPG, PNG atau WEBP'
      : 'JPG, PNG atau WEBP'

/** Why a file can't be uploaded as `kind`, or null when it can. */
export function uploadProblem(kind: FileKind, file: { type: string; size: number }) {
  const rule = uploadRules[kind]
  if (!rule.types.includes(file.type)) return `Format file harus ${typeLabel(rule.types)}`
  if (file.size > rule.maxBytes) return `Ukuran file maksimal ${formatBytes(rule.maxBytes)}`
  if (file.size === 0) return 'File kosong'
  return null
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`
  if (bytes >= 1024 * MB) {
    return `${(bytes / (1024 * MB)).toFixed(1).replace('.', ',').replace(',0', '')} GB`
  }
  return `${(bytes / MB)
    .toFixed(bytes < 10 * MB ? 1 : 0)
    .replace('.', ',')
    .replace(',0', '')} MB`
}
