// Quotation and invoice, "Modern" template (FR-PDF-5): the tenant's own colour on
// the letterhead, the table head and the amount to pay, wider margins and money
// written the Indonesian way (24.000.000). Two looks share one layout: `band`
// puts the letterhead on a full-width coloured band, `clean` keeps the page
// white under a thin coloured bar. Labels come in English (the default) or
// Indonesian; the tenant's own texts are printed as they wrote them.
import { amountInWords, quoteTextDefaults, terbilang } from '@fabrikasi/core'
import type { jsPDF } from 'jspdf'
import { autoTable, type CellHookData, type RowInput } from 'jspdf-autotable'
import {
  type Brand,
  bankRows,
  drawImage,
  drawSignature,
  FONT,
  idDate,
  itemText,
  lastTableY,
  listLines,
  moneyDot,
  newDocument,
  percent,
  qty,
  setFont,
  toBytes,
} from './common'
import type { InvoicePdf } from './invoice'
import { cleanAddress, oneLine, type PdfLine, type PdfTotals, type QuotePdf } from './quote'

export type ModernLook = 'band' | 'clean'
export type DocumentLanguage = 'en' | 'id'

export interface ModernOptions {
  look: ModernLook
  /** "#0f208a" */
  color: string
  language?: DocumentLanguage
}

const enDate = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export const labels = {
  en: {
    date: (date: string) => enDate.format(new Date(`${date}T00:00:00Z`)),
    words: amountInWords,
    contact: 'Contact:',
    quoteTitle: 'QUOTATION',
    invoiceTitle: 'INVOICE',
    number: 'Number',
    issued: 'Date',
    validUntil: 'Valid until',
    dueDate: 'Due date',
    notes: 'Notes',
    to: 'To',
    subject: 'Subject',
    defaultSubject: 'Quotation',
    quoteTotal: 'Quotation total',
    amountDue: 'Amount due',
    due: 'Due',
    salutation: 'Dear Sir/Madam,',
    opening: 'Further to your request, we are pleased to submit our quotation as follows:',
    closing:
      'We hope this quotation meets your requirements and look forward to your order. Thank you for your attention and cooperation.',
    head: ['No', 'Description', 'Qty', 'Unit', 'Unit price', 'Amount'],
    gross: 'Gross amount',
    discount: 'Discount',
    subtotal: 'Subtotal',
    taxBase: 'Tax base (DPP)',
    tax: 'VAT',
    total: 'Total',
    totalDue: 'Total due',
    retention: 'Retention',
    terms: 'Terms & conditions',
    payment: 'Payment',
    quoteBank: 'Payment details',
    invoiceBank: 'Please transfer to',
    bank: 'Bank',
    branch: 'Branch',
    accountNumber: 'Account no.',
    accountName: 'Account name',
    inWords: 'Amount in words',
    regards: 'Sincerely,',
    page: (index: number, count: number) => `Page ${index} of ${count}`,
  },
  id: {
    date: idDate,
    words: terbilang,
    contact: 'CP.',
    quoteTitle: 'PENAWARAN HARGA',
    invoiceTitle: 'INVOICE',
    number: 'Nomor',
    issued: 'Tanggal',
    validUntil: 'Berlaku sampai',
    dueDate: 'Jatuh tempo',
    notes: 'Catatan',
    to: 'Kepada Yth.',
    subject: 'Perihal',
    defaultSubject: 'Penawaran harga',
    quoteTotal: 'Total penawaran',
    amountDue: 'Jumlah tagihan',
    due: 'Jatuh tempo',
    salutation: 'Dengan hormat,',
    opening: quoteTextDefaults.opening,
    closing: quoteTextDefaults.closing,
    head: ['No', 'Uraian', 'Vol', 'Sat', 'Harga satuan', 'Jumlah'],
    gross: 'Jumlah',
    discount: 'Diskon',
    subtotal: 'Subtotal',
    taxBase: 'DPP Nilai Lain',
    tax: 'PPN',
    total: 'Total',
    totalDue: 'Total tagihan',
    retention: 'Retensi',
    terms: 'Syarat & ketentuan',
    payment: 'Pembayaran',
    quoteBank: 'Informasi pembayaran',
    invoiceBank: 'Pembayaran ditransfer ke',
    bank: 'Bank',
    branch: 'Cabang',
    accountNumber: 'No. rekening',
    accountName: 'Atas nama',
    inWords: 'Terbilang',
    regards: 'Hormat kami,',
    page: (index: number, count: number) => `Halaman ${index} dari ${count}`,
  },
}

export type Labels = (typeof labels)['en']

export type Rgb = [number, number, number]
export type Style = 'normal' | 'bold' | 'italic'

export const page = { width: 612, height: 792 }
export const left = 40
export const right = page.width - 40
export const width = right - left
/** Where content starts on the pages after the first. */
export const continuedTop = 56
/** Content stays above the page footer. */
export const contentBottom = page.height - 56

export const ink: Rgb = [17, 24, 39]
export const muted: Rgb = [96, 104, 118]
export const hairline: Rgb = [221, 225, 231]
const white: Rgb = [255, 255, 255]

// ── Colour ──

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** The colour mixed toward white: 0 keeps it, 1 is white. */
const toWhite = (c: Rgb, amount: number) => c.map((v) => Math.round(v + (255 - v) * amount)) as Rgb

/** WCAG relative luminance. */
function luminance(c: Rgb) {
  const [r = 0, g = 0, b = 0] = c.map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrastWithWhite = (c: Rgb) => 1.05 / (luminance(c) + 0.05)

export interface Palette {
  accent: Rgb
  /** The accent as text on white; a colour too light to read falls back to ink. */
  accentText: Rgb
  /** Text on an accent fill. */
  onAccent: Rgb
  onAccentSoft: Rgb
  /** Light fill of the cards. */
  wash: Rgb
  /** Every other table row in the band look. */
  stripe: Rgb
}

export function palette(hex: string): Palette {
  const accent = hexToRgb(hex)
  const darkEnough = contrastWithWhite(accent) >= 3
  return {
    accent,
    accentText: darkEnough ? accent : ink,
    onAccent: darkEnough ? white : ink,
    onAccentSoft: darkEnough ? toWhite(accent, 0.78) : muted,
    wash: toWhite(accent, 0.93),
    stripe: toWhite(accent, 0.965),
  }
}

// ── Drawing helpers ──

export function font(doc: jsPDF, size: number, style: Style = 'normal', color: Rgb = ink) {
  setFont(doc, size, style)
  doc.setTextColor(color[0], color[1], color[2])
}

export const fill = (doc: jsPDF, c: Rgb) => doc.setFillColor(c[0], c[1], c[2])
export const stroke = (doc: jsPDF, c: Rgb) => doc.setDrawColor(c[0], c[1], c[2])

export const wrap = (doc: jsPDF, text: string, maxWidth: number) =>
  doc.splitTextToSize(text, maxWidth) as string[]

/** Starts a new page when a block of `height` doesn't fit below `y`. */
export function room(doc: jsPDF, y: number, height: number) {
  if (y + height <= contentBottom) return y
  doc.addPage('letter', 'portrait')
  return continuedTop
}

/**
 * A block that can be measured before it's drawn: called with `draw: false`
 * it only works out where it would end.
 */
export type Block = (top: number, draw: boolean) => number

/** Two blocks side by side, moved to a new page together when they don't fit. */
export function row(doc: jsPDF, y: number, blocks: Block[], gap = 0) {
  const height = Math.max(...blocks.map((block) => block(0, false)))
  const top = room(doc, y + gap, height)
  return Math.max(...blocks.map((block) => block(top, true)))
}

// ── Letterhead ──

function contactLines(doc: jsPDF, brand: Brand, t: Labels, maxWidth: number) {
  setFont(doc, 7.5)
  const lines: string[] = []
  if (brand.address) lines.push(...wrap(doc, oneLine(brand.address), maxWidth).slice(0, 3))
  if (brand.email) lines.push(brand.email)
  if (brand.website) lines.push(brand.website)
  if (brand.contact) lines.push(`${t.contact} ${brand.contact}`)
  return lines
}

function nameBlock(
  doc: jsPDF,
  brand: Brand,
  x: number,
  maxWidth: number,
  middle: number,
  colors: { name: Rgb; tagline: Rgb },
) {
  font(doc, 15, 'bold', colors.name)
  const name = wrap(doc, brand.name, maxWidth).slice(0, 2)
  const height = name.length * 17 + (brand.tagline ? 13 : 0)
  let y = middle - height / 2 + 12
  doc.text(name, x, y, { lineHeightFactor: 1.13 })
  y += (name.length - 1) * 17
  if (brand.tagline) {
    font(doc, 8, 'normal', colors.tagline)
    doc.text(wrap(doc, brand.tagline, maxWidth)[0] ?? '', x, y + 14)
  }
}

function contactBlock(doc: jsPDF, lines: string[], middle: number, color: Rgb) {
  font(doc, 7.5, 'normal', color)
  let y = middle - (lines.length * 10.5) / 2 + 7.5
  for (const line of lines) {
    doc.text(line, right, y, { align: 'right' })
    y += 10.5
  }
}

/** The band look: the letterhead in white on a full-width coloured band. */
function bandHeader(doc: jsPDF, brand: Brand, pal: Palette, t: Labels) {
  const height = 96
  fill(doc, pal.accent)
  doc.rect(0, 0, page.width, height, 'F')
  let x = left
  if (brand.logo) {
    fill(doc, white)
    doc.roundedRect(left, 18, 66, 60, 8, 8, 'F')
    drawImage(doc, brand.logo, { x: left + 6, y: 23, w: 54, h: 50 })
    x = left + 80
  }
  const contact = contactLines(doc, brand, t, 200)
  nameBlock(doc, brand, x, right - 216 - x, height / 2, {
    name: pal.onAccent,
    tagline: pal.onAccentSoft,
  })
  contactBlock(doc, contact, height / 2, pal.onAccentSoft)
  return height
}

/** The clean look: a thin coloured bar, the logo and name in colour, a hairline below. */
function cleanHeader(doc: jsPDF, brand: Brand, pal: Palette, t: Labels) {
  fill(doc, pal.accent)
  doc.rect(0, 0, page.width, 6, 'F')
  let x = left
  if (brand.logo) {
    drawImage(doc, brand.logo, { x: left, y: 26, w: 62, h: 48 })
    x = left + 76
  }
  const contact = contactLines(doc, brand, t, 200)
  const middle = 50
  nameBlock(doc, brand, x, right - 216 - x, middle, { name: pal.accentText, tagline: muted })
  contactBlock(doc, contact, middle, muted)
  const y = Math.max(86, middle + (contact.length * 10.5) / 2 + 10)
  stroke(doc, hairline)
  doc.setLineWidth(0.8)
  doc.line(left, y, right, y)
  return y
}

const letterhead = (doc: jsPDF, brand: Brand, pal: Palette, look: ModernLook, t: Labels) =>
  look === 'band' ? bandHeader(doc, brand, pal, t) : cleanHeader(doc, brand, pal, t)

/** The title on the left, number and dates on the right. */
function titleBlock(
  doc: jsPDF,
  pal: Palette,
  title: string,
  meta: [string, string][],
  top: number,
) {
  font(doc, 20, 'bold', pal.accentText)
  doc.text(title, left, top + 34)
  let y = top + 24
  for (const [label, value] of meta) {
    font(doc, 7.5, 'normal', muted)
    doc.text(label, right - 190, y)
    font(doc, 8.5, 'bold')
    doc.text(value, right, y, { align: 'right' })
    y += 13
  }
  return Math.max(top + 42, y - 4)
}

// ── Cards ──

interface CardLine {
  text: string
  size: number
  style?: Style
  color?: Rgb
  /** Extra space above the line. */
  space?: number
}

interface Card {
  label: string
  lines: CardLine[]
}

const cardPad = 12

function cardHeight(doc: jsPDF, card: Card, cardWidth: number) {
  let height = cardPad + 7.5
  for (const line of card.lines) {
    font(doc, line.size, line.style)
    height +=
      (line.space ?? 0) + wrap(doc, line.text, cardWidth - 2 * cardPad).length * line.size * 1.3
  }
  return height + cardPad
}

/** A card: a filled rounded box in the band look, a coloured edge in the clean look. */
function drawCard(
  doc: jsPDF,
  pal: Palette,
  look: ModernLook,
  card: Card,
  box: { x: number; y: number; w: number; h: number },
) {
  if (look === 'band') {
    fill(doc, pal.wash)
    doc.roundedRect(box.x, box.y, box.w, box.h, 6, 6, 'F')
  } else {
    fill(doc, pal.accent)
    doc.rect(box.x, box.y, 2.5, box.h, 'F')
  }
  const x = box.x + cardPad
  let y = box.y + cardPad + 4
  font(doc, 7.5, 'normal', muted)
  doc.text(card.label, x, y)
  y += 3.5
  for (const line of card.lines) {
    font(doc, line.size, line.style, line.color)
    y += line.space ?? 0
    for (const text of wrap(doc, line.text, box.w - 2 * cardPad)) {
      y += line.size * 1.3
      doc.text(text, x, y - line.size * 0.3)
    }
  }
}

/** Cards in a row, all as tall as the tallest. */
function cardRow(doc: jsPDF, pal: Palette, look: ModernLook, top: number, cards: Card[]) {
  const gap = 14
  const cardWidth = (width - gap * (cards.length - 1)) / cards.length
  const height = Math.max(...cards.map((card) => cardHeight(doc, card, cardWidth)))
  cards.forEach((card, index) => {
    drawCard(doc, pal, look, card, {
      x: left + index * (cardWidth + gap),
      y: top,
      w: cardWidth,
      h: height,
    })
  })
  return top + height
}

/** A card as a block of the given width, for a row next to the totals or signature. */
const cardBlock =
  (doc: jsPDF, pal: Palette, look: ModernLook, card: Card, cardWidth: number): Block =>
  (top, draw) => {
    const height = cardHeight(doc, card, cardWidth)
    if (draw) drawCard(doc, pal, look, card, { x: left, y: top, w: cardWidth, h: height })
    return top + height
  }

function customerCard(
  customer: { name: string; address: string | null },
  attention: string | null,
  t: Labels,
): Card {
  return {
    label: t.to,
    lines: [
      { text: customer.name, size: 10, style: 'bold' },
      ...(attention ? [{ text: `Attn: ${attention}`, size: 8.5 }] : []),
      ...(customer.address
        ? [
            {
              text: cleanAddress(customer.address).replace(/,(\s*,)+/g, ','),
              size: 8,
              color: muted,
              space: 2,
            },
          ]
        : []),
    ],
  }
}

// ── Items ──

export const descWidth = 252
export const cellPad = { top: 6, right: 6, bottom: 6, left: 6 }
export const columnAlign = ['center', 'left', 'right', 'center', 'right', 'right'] as const

/**
 * The items table. A description's first line is bold and its details muted
 * below it, so each item is drawn by hand inside the cell autoTable sizes.
 */
function itemsTable(
  doc: jsPDF,
  pal: Palette,
  look: ModernLook,
  t: Labels,
  items: PdfLine[],
  totals: PdfTotals,
  startY: number,
) {
  // With a discount, the amount shows unit × vol so each row adds up (as in Klasik).
  const discounted = Number(totals.discount) > 0
  const textWidth = descWidth - cellPad.left - cellPad.right
  const descriptions = items.map((item) => {
    const [first = '', ...rest] = itemText(item).split('\n')
    setFont(doc, 8, 'bold')
    const title = wrap(doc, first, textWidth)
    setFont(doc, 7.5)
    const details = rest.flatMap((line) => wrap(doc, line, textWidth))
    return { title, details }
  })
  const body: RowInput[] = items.map((item, index) => [
    String(index + 1),
    [...(descriptions[index]?.title ?? []), ...(descriptions[index]?.details ?? [])].join('\n'),
    qty(item.qty),
    item.unit,
    moneyDot(item.unitPrice),
    moneyDot(discounted ? Number(item.amount) + Number(item.discount ?? 0) : item.amount),
  ])

  autoTable(doc, {
    startY,
    margin: {
      left,
      right: page.width - right,
      top: continuedTop,
      bottom: page.height - contentBottom,
    },
    tableWidth: width,
    theme: 'plain',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    head: [t.head],
    body,
    styles: {
      font: FONT,
      fontStyle: 'normal',
      fontSize: 8,
      textColor: ink,
      cellPadding: cellPad,
      valign: 'top',
      overflow: 'linebreak',
    },
    headStyles:
      look === 'band'
        ? { fillColor: pal.accent, textColor: pal.onAccent, fontStyle: 'bold' }
        : { fillColor: pal.wash, textColor: pal.accentText, fontStyle: 'bold' },
    alternateRowStyles: look === 'band' ? { fillColor: pal.stripe } : {},
    columnStyles: {
      0: { cellWidth: 26 },
      1: { cellWidth: descWidth },
      2: { cellWidth: 40 },
      3: { cellWidth: 38 },
      4: { cellWidth: 84 },
      5: { cellWidth: 92 },
    },
    didParseCell: (data: CellHookData) => {
      data.cell.styles.halign = columnAlign[data.column.index] ?? 'left'
    },
    willDrawCell: (data: CellHookData) => {
      if (data.section === 'body' && data.column.index === 1) data.cell.text = []
    },
    didDrawCell: (data: CellHookData) => {
      const { cell } = data
      if (data.section === 'head') {
        if (look === 'clean') {
          stroke(doc, pal.accent)
          doc.setLineWidth(1)
          doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height)
        }
        return
      }
      if (data.section !== 'body') return
      stroke(doc, hairline)
      doc.setLineWidth(0.5)
      doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height)
      const description = descriptions[data.row.index]
      if (data.column.index !== 1 || !description) return
      // Baselines as autoTable places them: the top padding plus 0.85 of the font size.
      const lineHeight = 8 * doc.getLineHeightFactor()
      const x = cell.x + cellPad.left
      let y = cell.y + cellPad.top + 8 * 0.85
      font(doc, 8, 'bold')
      for (const line of description.title) {
        doc.text(line, x, y)
        y += lineHeight
      }
      font(doc, 7.5, 'normal', muted)
      for (const line of description.details) {
        doc.text(line, x, y)
        y += lineHeight
      }
    },
  })
  return lastTableY(doc, startY)
}

// ── Totals ──

export interface Totals {
  lines: [string, string][]
  final: [string, string]
}

export function totalLines(totals: PdfTotals, t: Labels, finalLabel = t.total): Totals {
  const lines: [string, string][] = []
  if (Number(totals.discount) > 0) {
    lines.push([t.gross, moneyDot(Number(totals.subtotal) + Number(totals.discount))])
    lines.push([t.discount, `-${moneyDot(totals.discount)}`])
  }
  if (totals.taxMode === 'none') return { lines, final: [finalLabel, moneyDot(totals.subtotal)] }
  lines.push([t.subtotal, moneyDot(totals.subtotal)])
  if (totals.taxMode === 'ppn_dpp_nilai_lain') lines.push([t.taxBase, moneyDot(totals.taxBase)])
  lines.push([`${t.tax} ${percent(totals.taxRate)}`, moneyDot(totals.tax)])
  return { lines, final: [finalLabel, moneyDot(totals.total)] }
}

export function invoiceTotals(invoice: InvoicePdf, t: Labels): Totals {
  if (Number(invoice.retention) <= 0) return totalLines(invoice, t, t.totalDue)
  const { lines, final } = totalLines(invoice, t)
  const label = invoice.retentionPercent
    ? `${t.retention} ${percent(invoice.retentionPercent)}`
    : t.retention
  return {
    lines: [...lines, final, [label, `-${moneyDot(invoice.retention)}`]],
    final: [t.amountDue, moneyDot(invoice.amountDue)],
  }
}

const totalsWidth = 222

const totalsBlock =
  (doc: jsPDF, pal: Palette, look: ModernLook, { lines, final }: Totals): Block =>
  (top, draw) => {
    const x = right - totalsWidth
    let y = top
    for (const [label, value] of lines) {
      y += 15
      if (!draw) continue
      font(doc, 8.5, 'normal', muted)
      doc.text(label, x + 10, y)
      font(doc, 8.5)
      doc.text(value, right - 10, y, { align: 'right' })
    }
    y += lines.length > 0 ? 9 : 0
    if (!draw) return y + 28
    if (look === 'band') {
      fill(doc, pal.accent)
      doc.roundedRect(x, y, totalsWidth, 28, 5, 5, 'F')
      font(doc, 9.5, 'bold', pal.onAccent)
    } else {
      stroke(doc, pal.accent)
      doc.setLineWidth(1.2)
      doc.line(x, y, right, y)
      font(doc, 10, 'bold', pal.accentText)
    }
    doc.text(final[0], x + 10, y + 18)
    doc.text(`Rp ${final[1]}`, right - 10, y + 18, { align: 'right' })
    return y + 28
  }

// ── Terms, bank details, signature ──

const sideWidth = width - totalsWidth - 30

const termsBlock =
  (doc: jsPDF, terms: string[], t: Labels): Block =>
  (top, draw) => {
    if (terms.length === 0) return top
    let y = top + 15
    if (draw) {
      font(doc, 8.5, 'bold')
      doc.text(t.terms, left, y)
    }
    y += 3
    terms.forEach((term, index) => {
      font(doc, 8)
      const lines = wrap(doc, term, sideWidth - 14)
      y += 12
      if (draw) {
        doc.text(`${index + 1}.`, left, y)
        doc.text(lines, left + 14, y, { lineHeightFactor: 1.3 })
      }
      y += (lines.length - 1) * 10.4
    })
    return y + 4
  }

function bankCard(brand: Brand, label: string, t: Labels): Card | null {
  const rows: [string, string][] = [
    ...bankRows(brand, {
      bank: t.bank,
      branch: t.branch,
      number: t.accountNumber,
      name: t.accountName,
    }),
    ...(brand.npwp ? ([['NPWP', brand.npwp]] as [string, string][]) : []),
    ...(brand.pkpNumber
      ? ([
          [
            'SP PKP',
            brand.pkpDate ? `${brand.pkpNumber}, ${t.date(brand.pkpDate)}` : brand.pkpNumber,
          ],
        ] as [string, string][])
      : []),
  ]
  if (rows.length === 0) return null
  return {
    label,
    lines: rows.map(([name, value], index) => ({
      text: `${name}: ${value}`,
      size: 8.5,
      style: name === t.accountNumber ? 'bold' : 'normal',
      space: index === 0 ? 1 : 0,
    })),
  }
}

/** Place and date, "Sincerely,", the signature, the signer's name and title. */
export const signatureBlock =
  (doc: jsPDF, brand: Brand, date: string, t: Labels): Block =>
  (top, draw) => {
    const centerX = right - 80
    if (!draw) return top + 111
    let y = top + 10
    font(doc, 8.5)
    const place = [brand.documentCity, t.date(date)].filter(Boolean).join(', ')
    doc.text(place, centerX, y, { align: 'center' })
    y += 12
    doc.text(t.regards, centerX, y, { align: 'center' })
    drawSignature(doc, brand, centerX, y + 4, { w: 84, h: 56 })
    y += 74
    if (brand.signerName) {
      font(doc, 8.5, 'bold')
      doc.text(brand.signerName, centerX, y, { align: 'center' })
    }
    y += 11
    if (brand.signerTitle) {
      font(doc, 7.5, 'normal', muted)
      doc.text(brand.signerTitle, centerX, y, { align: 'center' })
    }
    return y + 4
  }

/** Name and website on every page, with page numbers when there's more than one. */
function pageFooters(doc: jsPDF, brand: Brand, pal: Palette, t: Labels) {
  const count = doc.getNumberOfPages()
  for (let index = 1; index <= count; index++) {
    doc.setPage(index)
    if (index > 1) {
      fill(doc, pal.accent)
      doc.rect(0, 0, page.width, 6, 'F')
    }
    const y = page.height - 34
    stroke(doc, hairline)
    doc.setLineWidth(0.5)
    doc.line(left, y - 10, right, y - 10)
    font(doc, 7, 'normal', muted)
    doc.text([brand.name, brand.website].filter(Boolean).join('  ·  '), left, y)
    if (count > 1) doc.text(t.page(index, count), right, y, { align: 'right' })
  }
}

export function paragraph(doc: jsPDF, text: string, top: number) {
  font(doc, 8.5)
  const lines = wrap(doc, text, width)
  const y = room(doc, top, lines.length * 11.5)
  doc.text(lines, left, y, { lineHeightFactor: 1.35 })
  return y + (lines.length - 1) * 11.5
}

// ── Documents ──

/**
 * Quotes imported from the IJT app without a subject got "PENAWARAN HARGA" as a
 * placeholder; it reads as no subject, so the document's own wording is used.
 */
export const subjectOf = (subject: string, t: Labels) =>
  subject && subject.trim().toUpperCase() !== 'PENAWARAN HARGA' ? subject : t.defaultSubject

export function modernQuotePdf(quote: QuotePdf, brand: Brand, options: ModernOptions) {
  const { look } = options
  const t = labels[options.language ?? 'en']
  const pal = palette(options.color)
  const doc = newDocument('letter', 'portrait')

  let y = letterhead(doc, brand, pal, look, t)
  y = titleBlock(
    doc,
    pal,
    t.quoteTitle,
    [
      [t.number, quote.number],
      [t.issued, t.date(quote.issueDate)],
      [t.validUntil, t.date(quote.validUntil)],
    ],
    y,
  )
  y = cardRow(doc, pal, look, y + 14, [
    customerCard(quote.customer, quote.attention, t),
    {
      label: t.subject,
      lines: [
        { text: subjectOf(quote.subject, t), size: 9.5, style: 'bold' },
        { text: t.quoteTotal, size: 7.5, color: muted, space: 6 },
        { text: `Rp ${moneyDot(quote.total)}`, size: 14, style: 'bold', color: pal.accentText },
      ],
    },
  ])

  // The opening and closing the tenant wrote are theirs; otherwise the defaults in the document's language.
  y = paragraph(doc, t.salutation, y + 22)
  y = paragraph(doc, brand.quoteOpening || t.opening, y + 14)
  y = itemsTable(doc, pal, look, t, quote.items, quote, y + 10)

  // The validity is in the heading, so the terms start with payment.
  const terms = [
    ...(quote.paymentTerms ? [`${t.payment}: ${quote.paymentTerms}`] : []),
    ...listLines(quote.terms),
  ]
  y = row(doc, y, [termsBlock(doc, terms, t), totalsBlock(doc, pal, look, totalLines(quote, t))], 6)
  y = paragraph(doc, brand.quoteClosing || t.closing, y + 20)

  const bank = bankCard(brand, t.quoteBank, t)
  row(
    doc,
    y,
    [
      ...(bank ? [cardBlock(doc, pal, look, bank, sideWidth)] : []),
      signatureBlock(doc, brand, quote.issueDate, t),
    ],
    12,
  )

  pageFooters(doc, brand, pal, t)
  return toBytes(doc)
}

export interface ModernInvoicePdf extends InvoicePdf {
  dueDate?: string | null
}

export function modernInvoicePdf(invoice: ModernInvoicePdf, brand: Brand, options: ModernOptions) {
  const { look } = options
  const t = labels[options.language ?? 'en']
  const pal = palette(options.color)
  const doc = newDocument('letter', 'portrait', { italic: true })

  let y = letterhead(doc, brand, pal, look, t)
  y = titleBlock(
    doc,
    pal,
    t.invoiceTitle,
    [
      [t.number, invoice.number],
      [t.issued, t.date(invoice.issueDate)],
      ...(invoice.dueDate ? ([[t.dueDate, t.date(invoice.dueDate)]] as [string, string][]) : []),
    ],
    y,
  )
  y = cardRow(doc, pal, look, y + 14, [
    customerCard(invoice.customer, invoice.attention, t),
    {
      label: t.amountDue,
      lines: [
        {
          text: `Rp ${moneyDot(invoice.amountDue)}`,
          size: 16,
          style: 'bold',
          color: pal.accentText,
          space: 2,
        },
        ...(invoice.dueDate
          ? [{ text: `${t.due} ${t.date(invoice.dueDate)}`, size: 8, color: muted, space: 2 }]
          : []),
        ...(invoice.notes ? [{ text: invoice.notes, size: 8.5, space: 4 }] : []),
      ],
    },
  ])

  y = itemsTable(doc, pal, look, t, invoice.items, invoice, y + 22)

  const words: Card = {
    label: t.inWords,
    lines: [{ text: t.words(invoice.amountDue), size: 8.5, style: 'italic', space: 1 }],
  }
  y = row(
    doc,
    y,
    [
      (top, draw) => cardBlock(doc, pal, look, words, sideWidth)(top + 10, draw),
      totalsBlock(doc, pal, look, invoiceTotals(invoice, t)),
    ],
    6,
  )

  const bank = bankCard(brand, t.invoiceBank, t)
  row(
    doc,
    y,
    [
      ...(bank ? [cardBlock(doc, pal, look, bank, sideWidth)] : []),
      signatureBlock(doc, brand, invoice.issueDate, t),
    ],
    24,
  )

  pageFooters(doc, brand, pal, t)
  return toBytes(doc)
}
