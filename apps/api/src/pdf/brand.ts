import { documentProfile, getFile } from '@fabrikasi/core'
import type { Tx } from '@fabrikasi/db'
import { storage } from '../storage'
import type { Brand, PdfImage } from './common'

const imageFormats: Record<string, PdfImage['format']> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WEBP',
}

async function loadImage(tx: Tx, fileId: string | null): Promise<PdfImage | null> {
  if (!fileId) return null
  const file = await getFile(tx, fileId)
  const format = imageFormats[file.contentType]
  if (!format) return null
  const data = await storage.get(file.storageKey)
  return data ? { data, format } : null
}

/** The tenant's company details and images for a PDF. */
export async function loadBrand(tx: Tx): Promise<Brand> {
  const { logoFileId, signatureFileId, stampFileId, ...profile } = await documentProfile(tx)
  return {
    ...profile,
    logo: await loadImage(tx, logoFileId),
    signature: await loadImage(tx, signatureFileId),
    stamp: await loadImage(tx, stampFileId),
  }
}

/** A PDF response, shown in the browser with a file name for saving. */
/** A file name every OS accepts, e.g. "Penawaran Q-2026-001.pdf". */
export const pdfFilename = (file: { name: string }) =>
  `${file.name.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`

export function pdfResponse(file: { bytes: Uint8Array<ArrayBuffer>; name: string }) {
  const { bytes } = file
  const name = pdfFilename(file)
  return new Response(bytes, {
    headers: {
      'content-type': 'application/pdf',
      'content-length': String(bytes.byteLength),
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
