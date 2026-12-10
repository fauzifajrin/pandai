// Shared pieces of the "Klasik" PDF templates, ported from the IJT app's jsPDF
// code. Coordinates are in points and match the originals exactly, so a tenant
// migrating from IJT gets the same documents.
import { readFileSync } from 'node:fs'
import type { DocumentLanguage, DocumentTemplate } from '@fabrikasi/core'
import { jsPDF } from 'jspdf'

/** Company details and images printed on every document, from the tenant's settings. */
export interface Brand {
  name: string
  tagline: string
  address: string
  email: string
  website: string
  contact: string
  bankName: string
  bankBranch: string
  bankAccountNumber: string
  bankAccountName: string
  npwp: string
  pkpNumber: string
  /** YYYY-MM-DD */
  pkpDate: string | null
  signerName: string
  signerTitle: string
  documentCity: string
  quoteOpening: string
  quoteClosing: string
  /** The template for quotes and invoices, and the Simple template's colour and labels. */
  template: DocumentTemplate
  color: string
  language: DocumentLanguage
  logo: PdfImage | null
  signature: PdfImage | null
  stamp: PdfImage | null
}

export interface PdfImage {
  data: Uint8Array
  format: 'PNG' | 'JPEG' | 'WEBP'
}

export const letter = { width: 612, height: 792 }
const contentWidth = 468
/** Content is centered on the page; shifting it makes the page look skewed. */
export const content = {
  x: (letter.width - contentWidth) / 2,
  width: contentWidth,
  right: (letter.width + contentWidth) / 2,
}
export const tableCenterX = content.x + content.width / 2

export const FONT = 'DejaVuSans'
type FontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic'

const fontFiles: Record<FontStyle, string> = {
  normal: 'DejaVuSans.ttf',
  bold: 'DejaVuSans-Bold.ttf',
  italic: 'DejaVuSans-Oblique.ttf',
  bolditalic: 'DejaVuSans-BoldOblique.ttf',
}
const fontCache = new Map<FontStyle, string>()

function fontData(style: FontStyle) {
  let data = fontCache.get(style)
  if (!data) {
    const url = new URL(`../../assets/fonts/${fontFiles[style]}`, import.meta.url)
    data = readFileSync(url, 'base64')
    fontCache.set(style, data)
  }
  return data
}

/**
 * A new document with DejaVu Sans registered. The fonts are bundled so the
 * output doesn't depend on what the server has installed (FR-PDF-4).
 */
export function newDocument(
  format: 'letter' | 'a5',
  orientation: 'portrait' | 'landscape',
  { italic = false } = {},
) {
  const doc = new jsPDF({ unit: 'pt', format, orientation, compress: true })
  const styles: FontStyle[] = italic
    ? ['normal', 'bold', 'italic', 'bolditalic']
    : ['normal', 'bold']
  for (const style of styles) {
    const file = fontFiles[style]
    doc.addFileToVFS(file, fontData(style))
    doc.addFont(file, FONT, style)
  }
  return doc
}

export function setFont(doc: jsPDF, size: number, style: FontStyle = 'normal') {
  doc.setFont(FONT, style)
  doc.setFontSize(size)
  doc.setTextColor(0, 0, 0)
}

export const toBytes = (doc: jsPDF) => new Uint8Array(doc.output('arraybuffer'))

// ── Formatting ──

const longDate = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
/** "08 Desember 2026" for a YYYY-MM-DD date. */
export const idDate = (date: string) => longDate.format(new Date(`${date}T00:00:00Z`))

const commaMoney = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const dotMoney = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })
/** "24,000,000": penawaran and invoice group thousands with commas, as in the IJT app. */
export const money = (value: string | number) => commaMoney.format(Number(value))
/** "24.000.000": the kwitansi groups them with dots. */
export const moneyDot = (value: string | number) => dotMoney.format(Number(value))

/** "12", "2.5": quantities without trailing zeros. */
export const qty = (value: string | number) => String(Number(value))

const rate = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 })
export const percent = (value: string | number) => `${rate.format(Number(value))}%`

/** Lines of a free-text list, without the numbering people type themselves. */
export const listLines = (text: string | null | undefined) =>
  (text ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(\d+[.)]|[-•*])\s+/, '').trim())
    .filter(Boolean)

/** A line item's description: the first line, then any details below it. */
export const itemText = (item: { description: string; details?: string | null }) =>
  [item.description, item.details ?? '']
    .join('\n')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .join('\n')

// ── Images ──

/**
 * Draws an image into a box. An image close to the box's shape fills it, the
 * way the IJT templates drew their logo; anything else keeps its proportions
 * and is centered, so another tenant's logo isn't squashed.
 */
export function drawImage(
  doc: jsPDF,
  image: PdfImage | null,
  box: { x: number; y: number; w: number; h: number },
) {
  if (!image) return
  try {
    const { width, height } = doc.getImageProperties(image.data)
    let { x, y, w, h } = box
    const ratio = width / height / (w / h)
    if (Math.abs(ratio - 1) > 0.15) {
      if (ratio > 1) {
        h = w / (width / height)
        y += (box.h - h) / 2
      } else {
        w = h * (width / height)
        x += (box.w - w) / 2
      }
    }
    doc.addImage(image.data, image.format, x, y, w, h)
  } catch {
    // An image jsPDF can't read leaves an empty space rather than failing the document.
  }
}

/** The stamp sits under the left half of the signature, the way it's pressed on paper. */
export function drawSignature(
  doc: jsPDF,
  brand: Brand,
  centerX: number,
  top: number,
  size: { w: number; h: number },
) {
  drawImage(doc, brand.stamp, { x: centerX - size.w / 2 - 20, y: top, w: size.h, h: size.h })
  drawImage(doc, brand.signature, { x: centerX - size.w / 2, y: top, w: size.w, h: size.h })
}

/** Bank account rows that have a value. */
export function bankRows(
  brand: Brand,
  labels: { bank: string; branch?: string; number: string; name: string },
) {
  const rows: [string, string][] = [
    [labels.bank, brand.bankName],
    ...(labels.branch ? ([[labels.branch, brand.bankBranch]] as [string, string][]) : []),
    [labels.number, brand.bankAccountNumber],
    [labels.name, brand.bankAccountName || brand.name],
  ]
  return brand.bankAccountNumber ? rows.filter(([, value]) => value) : []
}

export type AutoTableDoc = jsPDF & { lastAutoTable?: { finalY: number } }
export const lastTableY = (doc: jsPDF, fallback: number) =>
  (doc as AutoTableDoc).lastAutoTable?.finalY ?? fallback
