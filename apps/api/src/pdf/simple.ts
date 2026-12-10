// Quotation and invoice, "Simple" template (FR-PDF-5): the Klasik layout (letterhead,
// numbered grid, totals under the table, bank details and terms, signature) drawn
// the modern way: thin grey lines, wider margins, one accent colour on the rule
// under the letterhead and on the title, money as 24.000.000. Labels are English
// or Indonesian; the tenant's own texts are printed as they wrote them.
import { amountInWords, type DocumentLanguage, quoteTextFor, terbilang } from '@fabrikasi/core'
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

const enDate = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const labels = {
  en: {
    date: (date: string) => enDate.format(new Date(`${date}T00:00:00Z`)),
    words: amountInWords,
    contact: 'Contact:',
    quoteTitle: 'QUOTATION',
    invoiceTitle: 'INVOICE',
    number: 'No.',
    issued: 'Date',
    validUntil: 'Valid until',
    dueDate: 'Due date',
    notes: 'Notes',
    subject: 'Subject',
    to: 'To',
    salutation: 'Dear Sir/Madam,',
    head: ['No', 'Description', 'Qty', 'Unit', 'Unit price', 'Amount'],
    gross: 'Gross amount',
    discount: 'Discount',
    subtotal: 'Subtotal',
    taxBase: 'Tax base (DPP)',
    tax: 'VAT',
    total: 'Total',
    totalDue: 'Total due',
    amountDue: 'Amount due',
    retention: 'Retention',
    inWords: 'Amount in words',
    terms: 'Terms & conditions',
    payment: 'Payment',
    quoteBank: 'Payment details',
    invoiceBank: 'Please transfer to',
    bank: 'Bank',
    branch: 'Branch',
    accountNumber: 'Account no.',
    accountName: 'Account name',
    regards: 'Sincerely,',
    page: (index: number, count: number) => `Page ${index} of ${count}`,
  },
  id: {
    date: idDate,
    words: terbilang,
    contact: 'CP.',
    quoteTitle: 'PENAWARAN HARGA',
    invoiceTitle: 'INVOICE',
    number: 'No.',
    issued: 'Tanggal',
    validUntil: 'Berlaku sampai',
    dueDate: 'Jatuh tempo',
    notes: 'Catatan',
    subject: 'Perihal',
    to: 'Kepada Yth.',
    salutation: 'Dengan hormat,',
    head: ['No', 'Uraian', 'Vol', 'Sat', 'Harga satuan', 'Jumlah'],
    gross: 'Jumlah',
    discount: 'Diskon',
    subtotal: 'Subtotal',
    taxBase: 'DPP Nilai Lain',
    tax: 'PPN',
    total: 'Total',
    totalDue: 'Total tagihan',
    amountDue: 'Jumlah tagihan',
    retention: 'Retensi',
    inWords: 'Terbilang',
    terms: 'Syarat & ketentuan',
    payment: 'Pembayaran',
    quoteBank: 'Informasi pembayaran',
    invoiceBank: 'Pembayaran ditransfer ke',
    bank: 'Bank',
    branch: 'Cabang',
    accountNumber: 'No. rekening',
    accountName: 'Atas nama',
    regards: 'Hormat kami,',
    page: (index: number, count: number) => `Halaman ${index} dari ${count}`,
  },
} satisfies Record<DocumentLanguage, unknown>

export type Labels = (typeof labels)['en']
export type Rgb = [number, number, number]
type Style = 'normal' | 'bold' | 'italic' | 'bolditalic'

export const page = { width: 612, height: 792 }
export const left = 40
export const right = page.width - 40
export const width = right - left
export const half = width / 2
/** Where content starts on the pages after the first. */
export const continuedTop = 56
/** Content stays above the page footer. */
export const contentBottom = page.height - 56

export const ink: Rgb = [17, 24, 39]
export const muted: Rgb = [96, 104, 118]
export const hairline: Rgb = [221, 225, 231]
export const gridLine: Rgb = [208, 213, 221]
export const headFill: Rgb = [243, 244, 246]

// ── Colour ──

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** WCAG relative luminance. */
function luminance(c: Rgb) {
  const [r = 0, g = 0, b = 0] = c.map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The accent for the rule, and for the title unless it's too light to read on white. */
export function accentColors(hex: string) {
  const rule = /^#[0-9a-f]{6}$/i.test(hex) ? hexToRgb(hex) : ink
  const readable = 1.05 / (luminance(rule) + 0.05) >= 3
  return { rule, title: readable ? rule : ink }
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

/** Blocks side by side, moved to a new page together when they don't fit. */
export function row(doc: jsPDF, y: number, blocks: Block[], gap = 0) {
  const height = Math.max(...blocks.map((block) => block(0, false)))
  const top = room(doc, y + gap, height)
  return Math.max(...blocks.map((block) => block(top, true)))
}

export function paragraph(doc: jsPDF, text: string, top: number) {
  font(doc, 8.5)
  const lines = wrap(doc, text, width)
  const y = room(doc, top, lines.length * 11.5)
  doc.text(lines, left, y, { lineHeightFactor: 1.35 })
  return y + (lines.length - 1) * 11.5
}

// ── Letterhead and heading ──

/** Logo on the left, name and contact lines beside it, the accent rule below. */
export function letterhead(doc: jsPDF, brand: Brand, t: Labels, rule: Rgb) {
  let x = left
  if (brand.logo) {
    drawImage(doc, brand.logo, { x: left, y: 34, w: 62, h: 48 })
    x = left + 76
  }
  const maxWidth = right - x
  let y = 46
  font(doc, 15, 'bold')
  doc.text(wrap(doc, brand.name, maxWidth)[0] ?? '', x, y)
  if (brand.tagline) {
    y += 12
    font(doc, 8, 'normal', muted)
    doc.text(wrap(doc, brand.tagline, maxWidth)[0] ?? '', x, y)
  }
  font(doc, 7.5, 'normal', muted)
  const online = [
    brand.email,
    brand.website,
    brand.contact ? `${t.contact} ${brand.contact}` : '',
  ].filter(Boolean)
  const lines = [
    ...(brand.address ? wrap(doc, oneLine(brand.address), maxWidth) : []),
    ...(online.length > 0 ? wrap(doc, online.join('   ·   '), maxWidth) : []),
  ]
  y += 4
  for (const line of lines) {
    y += 10.5
    doc.text(line, x, y)
  }
  y = Math.max(y + 12, 92)
  stroke(doc, rule)
  doc.setLineWidth(1.5)
  doc.line(left, y, right, y)
  return y
}

export interface Recipient {
  name: string
  address: string | null
  attention: string | null
}

/**
 * The title, then two columns: number, dates and subject on the left, who it's
 * for on the right.
 */
export function heading(
  doc: jsPDF,
  t: Labels,
  title: { text: string; color: Rgb },
  meta: [string, string][],
  to: Recipient,
  top: number,
) {
  font(doc, 16, 'bold', title.color)
  doc.text(title.text, left, top + 30)

  const labelWidth = 62
  const valueWidth = half - labelWidth - 16
  let leftY = top + 52
  meta.forEach(([label, value], index) => {
    font(doc, 8, 'normal', muted)
    doc.text(label, left, leftY)
    font(doc, 8.5, index === 0 ? 'bold' : 'normal')
    const lines = wrap(doc, value, valueWidth)
    doc.text(lines, left + labelWidth, leftY, { lineHeightFactor: 1.3 })
    leftY += lines.length * 11.5 + 1.5
  })

  const x = left + half + 8
  const columnWidth = right - x
  let rightY = top + 52
  font(doc, 8, 'normal', muted)
  doc.text(t.to, x, rightY)
  rightY += 13
  font(doc, 9.5, 'bold')
  const name = wrap(doc, to.name, columnWidth)
  doc.text(name, x, rightY, { lineHeightFactor: 1.25 })
  rightY += (name.length - 1) * 12
  if (to.attention) {
    rightY += 12
    font(doc, 8.5)
    doc.text(`Attn: ${to.attention}`, x, rightY)
  }
  if (to.address) {
    font(doc, 8, 'normal', muted)
    const address = wrap(doc, cleanAddress(to.address).replace(/,(\s*,)+/g, ','), columnWidth)
    rightY += 12
    doc.text(address, x, rightY, { lineHeightFactor: 1.3 })
    rightY += (address.length - 1) * 10.4
  }
  return Math.max(leftY - 11.5, rightY)
}

// ── Items ──

const descWidth = 252
export const cellPad = { top: 6, right: 6, bottom: 6, left: 6 }
const columnAlign = ['center', 'left', 'right', 'center', 'right', 'right'] as const

/**
 * The items grid. Each description is drawn by hand: its first line bold and
 * the details below it in grey. `wordsRow` adds a full-width row under the items.
 */
function itemsTable(
  doc: jsPDF,
  t: Labels,
  items: PdfLine[],
  totals: PdfTotals,
  startY: number,
  wordsRow?: string,
) {
  // With a discount, the amount shows unit × qty so each row adds up (as in Klasik).
  const discounted = Number(totals.discount) > 0
  const textWidth = descWidth - cellPad.left - cellPad.right
  const descriptions = items.map((item) => {
    const [first = '', ...rest] = itemText(item).split('\n')
    setFont(doc, 8, 'bold')
    const title = wrap(doc, first, textWidth)
    setFont(doc, 7.5)
    return { title, details: rest.flatMap((line) => wrap(doc, line, textWidth)) }
  })
  const body: RowInput[] = items.map((item, index) => [
    String(index + 1),
    [...(descriptions[index]?.title ?? []), ...(descriptions[index]?.details ?? [])].join('\n'),
    qty(item.qty),
    item.unit,
    moneyDot(item.unitPrice),
    moneyDot(discounted ? Number(item.amount) + Number(item.discount ?? 0) : item.amount),
  ])
  if (wordsRow) {
    body.push([{ content: wordsRow, colSpan: 6, styles: { fontStyle: 'italic', halign: 'left' } }])
  }

  autoTable(doc, {
    startY,
    margin: {
      left,
      right: page.width - right,
      top: continuedTop,
      bottom: page.height - contentBottom,
    },
    tableWidth: width,
    theme: 'grid',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    head: [t.head],
    body,
    styles: {
      font: FONT,
      fontStyle: 'normal',
      fontSize: 8,
      textColor: ink,
      lineColor: gridLine,
      lineWidth: 0.5,
      cellPadding: cellPad,
      valign: 'top',
      overflow: 'linebreak',
    },
    headStyles: { fillColor: headFill, textColor: ink, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 26 },
      1: { cellWidth: descWidth },
      2: { cellWidth: 40 },
      3: { cellWidth: 38 },
      4: { cellWidth: 84 },
      5: { cellWidth: 92 },
    },
    didParseCell: (data: CellHookData) => {
      if (data.section === 'body' && data.row.index >= items.length) return
      data.cell.styles.halign = columnAlign[data.column.index] ?? 'left'
    },
    willDrawCell: (data: CellHookData) => {
      if (data.section === 'body' && data.column.index === 1 && data.row.index < items.length) {
        data.cell.text = []
      }
    },
    didDrawCell: (data: CellHookData) => {
      const description = descriptions[data.row.index]
      if (data.section !== 'body' || data.column.index !== 1 || !description) return
      // Baselines as autoTable places them: the top padding plus 0.85 of the font size.
      const { cell } = data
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

interface Totals {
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

/** With retention, the total is a line and what the customer pays now comes last. */
export function invoiceTotalLines(invoice: InvoicePdf, t: Labels): Totals {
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
const totalsLabelWidth = 116

/** Totals in grid cells right under the table, the last one shaded. */
export const totalsBlock =
  (doc: jsPDF, { lines, final }: Totals): Block =>
  (top, draw) => {
    const rows = [...lines, final]
    const rowHeight = 18
    if (!draw) return top + rows.length * rowHeight
    const x = right - totalsWidth
    rows.forEach(([label, value], index) => {
      const y = top + index * rowHeight
      const last = index === rows.length - 1
      if (last) {
        fill(doc, headFill)
        doc.rect(x, y, totalsWidth, rowHeight, 'F')
      }
      stroke(doc, gridLine)
      doc.setLineWidth(0.5)
      doc.rect(x, y, totalsWidth, rowHeight)
      doc.line(x + totalsLabelWidth, y, x + totalsLabelWidth, y + rowHeight)
      font(doc, last ? 9 : 8.5, last ? 'bold' : 'normal', last ? ink : muted)
      doc.text(label, x + 6, y + 12.5)
      font(doc, last ? 9 : 8.5, last ? 'bold' : 'normal')
      doc.text(last ? `Rp ${value}` : value, right - 6, y + 12.5, { align: 'right' })
    })
    return top + rows.length * rowHeight
  }

// ── Bank details, terms, signature, footer ──

/** Bank account, NPWP and SP PKP as label and value. */
export const bankBlock =
  (doc: jsPDF, brand: Brand, t: Labels, title: string): Block =>
  (top, draw) => {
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
    if (rows.length === 0) return top
    let y = top + 12
    if (draw) {
      font(doc, 8.5, 'bold')
      doc.text(title, left, y)
    }
    y += 3
    for (const [label, value] of rows) {
      y += 12
      if (!draw) continue
      font(doc, 8, 'normal', muted)
      doc.text(label, left, y)
      font(doc, 8.5, label === t.accountNumber ? 'bold' : 'normal')
      doc.text(value, left + 72, y)
    }
    return y + 4
  }

/** Numbered terms in the right half. */
const termsBlock =
  (doc: jsPDF, terms: string[], t: Labels): Block =>
  (top, draw) => {
    if (terms.length === 0) return top
    const x = left + half + 8
    const columnWidth = right - x - 14
    let y = top + 12
    if (draw) {
      font(doc, 8.5, 'bold')
      doc.text(t.terms, x, y)
    }
    y += 3
    terms.forEach((term, index) => {
      font(doc, 8)
      const lines = wrap(doc, term, columnWidth)
      y += 12
      if (draw) {
        doc.text(`${index + 1}.`, x, y)
        doc.text(lines, x + 14, y, { lineHeightFactor: 1.3 })
      }
      y += (lines.length - 1) * 10.4
    })
    return y + 4
  }

/** Place and date, "Sincerely,", the signature, the signer's name and title. */
const signatureBlock =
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

/** Name and website at the foot of every page, page numbers when there's more than one. */
export function pageFooters(doc: jsPDF, brand: Brand, t: Labels) {
  const count = doc.getNumberOfPages()
  for (let index = 1; index <= count; index++) {
    doc.setPage(index)
    const y = page.height - 34
    stroke(doc, hairline)
    doc.setLineWidth(0.5)
    doc.line(left, y - 10, right, y - 10)
    font(doc, 7, 'normal', muted)
    doc.text([brand.name, brand.website].filter(Boolean).join('  ·  '), left, y)
    if (count > 1) doc.text(t.page(index, count), right, y, { align: 'right' })
  }
}

/**
 * Quotes imported from the IJT app without a subject got "PENAWARAN HARGA" as a
 * placeholder; it would only repeat the title, so the row is left out.
 */
export const realSubject = (subject: string) =>
  subject.trim() && subject.trim().toUpperCase() !== 'PENAWARAN HARGA' ? subject.trim() : null

// ── Documents ──

export function simpleQuotePdf(quote: QuotePdf, brand: Brand) {
  const t = labels[brand.language]
  const accent = accentColors(brand.color)
  const text = quoteTextFor('simple', brand.language)
  const subject = realSubject(quote.subject)
  const doc = newDocument('letter', 'portrait')
  doc.setProperties({ title: `${t.quoteTitle} ${quote.number}`, creator: 'Fabrikasi' })

  let y = letterhead(doc, brand, t, accent.rule)
  y = heading(
    doc,
    t,
    { text: t.quoteTitle, color: accent.title },
    [
      [t.number, quote.number],
      [t.issued, t.date(quote.issueDate)],
      [t.validUntil, t.date(quote.validUntil)],
      ...(subject ? ([[t.subject, subject]] as [string, string][]) : []),
    ],
    { ...quote.customer, attention: quote.attention },
    y,
  )

  y = paragraph(doc, t.salutation, y + 24)
  y = paragraph(doc, brand.quoteOpening || text.opening, y + 13)
  y = itemsTable(doc, t, quote.items, quote, y + 10)
  y = row(doc, y, [totalsBlock(doc, totalLines(quote, t))])

  // The validity is in the heading, so the terms start with payment.
  const terms = [
    ...(quote.paymentTerms ? [`${t.payment}: ${quote.paymentTerms}`] : []),
    ...listLines(quote.terms),
  ]
  y = row(doc, y, [bankBlock(doc, brand, t, t.quoteBank), termsBlock(doc, terms, t)], 14)
  y = paragraph(doc, brand.quoteClosing || text.closing, y + 18)
  row(doc, y, [signatureBlock(doc, brand, quote.issueDate, t)], 6)

  pageFooters(doc, brand, t)
  return toBytes(doc)
}

export interface SimpleInvoicePdf extends InvoicePdf {
  dueDate?: string | null
}

export function simpleInvoicePdf(invoice: SimpleInvoicePdf, brand: Brand) {
  const t = labels[brand.language]
  const accent = accentColors(brand.color)
  const doc = newDocument('letter', 'portrait', { italic: true })
  doc.setProperties({ title: `${t.invoiceTitle} ${invoice.number}`, creator: 'Fabrikasi' })

  let y = letterhead(doc, brand, t, accent.rule)
  y = heading(
    doc,
    t,
    { text: t.invoiceTitle, color: accent.title },
    [
      [t.number, invoice.number],
      [t.issued, t.date(invoice.issueDate)],
      ...(invoice.dueDate ? ([[t.dueDate, t.date(invoice.dueDate)]] as [string, string][]) : []),
      ...(invoice.notes ? ([[t.notes, invoice.notes]] as [string, string][]) : []),
    ],
    { ...invoice.customer, attention: invoice.attention },
    y,
  )

  y = itemsTable(
    doc,
    t,
    invoice.items,
    invoice,
    y + 24,
    `${t.inWords}: ${t.words(invoice.amountDue)}`,
  )
  y = row(doc, y, [totalsBlock(doc, invoiceTotalLines(invoice, t))])
  row(
    doc,
    y,
    [bankBlock(doc, brand, t, t.invoiceBank), signatureBlock(doc, brand, invoice.issueDate, t)],
    16,
  )

  pageFooters(doc, brand, t)
  return toBytes(doc)
}

export const simpleLabels = labels
