// Quotation and invoice, "Simple" template (FR-PDF-5): the Klasik layout (letterhead,
// numbered grid, totals under the table, bank details and terms, signature) drawn
// the modern way: thin grey lines, wider margins, one accent colour on the rule
// under the letterhead and on the title, money as 24.000.000.
import type { jsPDF } from 'jspdf'
import { autoTable, type CellHookData, type RowInput } from 'jspdf-autotable'
import {
  type Brand,
  bankRows,
  drawImage,
  FONT,
  itemText,
  lastTableY,
  listLines,
  moneyDot,
  newDocument,
  qty,
  setFont,
  toBytes,
} from './common'
import {
  type Block,
  cellPad,
  columnAlign,
  contentBottom,
  continuedTop,
  descWidth,
  fill,
  font,
  hairline,
  ink,
  invoiceTotals,
  type Labels,
  labels,
  left,
  type ModernInvoicePdf,
  type ModernOptions,
  muted,
  type Palette,
  page,
  palette,
  paragraph,
  type Rgb,
  right,
  row,
  signatureBlock,
  stroke,
  subjectOf,
  type Totals,
  totalLines,
  width,
  wrap,
} from './modern'
import { cleanAddress, oneLine, type PdfLine, type PdfTotals, type QuotePdf } from './quote'

export type SimpleOptions = Omit<ModernOptions, 'look'>

const gridLine: Rgb = [208, 213, 221]
const headFill: Rgb = [243, 244, 246]
const half = width / 2

/** Logo on the left, name and contact lines beside it, an accent rule below. */
function letterhead(doc: jsPDF, brand: Brand, pal: Palette, t: Labels) {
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
    ...wrap(doc, online.join('   ·   '), maxWidth),
  ]
  y += 4
  for (const line of lines) {
    y += 10.5
    doc.text(line, x, y)
  }
  y = Math.max(y + 12, 92)
  stroke(doc, pal.accent)
  doc.setLineWidth(1.5)
  doc.line(left, y, right, y)
  return y
}

interface Recipient {
  name: string
  address: string | null
  attention: string | null
}

/**
 * The title, then two columns: number, dates and subject on the left, who it's
 * for on the right.
 */
function heading(
  doc: jsPDF,
  pal: Palette,
  t: Labels,
  title: string,
  meta: [string, string][],
  to: Recipient,
  top: number,
) {
  font(doc, 16, 'bold', pal.accentText)
  doc.text(title, left, top + 30)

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
    body.push([
      {
        content: wordsRow,
        colSpan: 6,
        styles: { fontStyle: 'italic', halign: 'left' },
      },
    ])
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

const totalsWidth = 222
const totalsLabelWidth = 116

/** Totals in grid cells right under the table, the last one shaded. */
const totalsBlock =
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

/** Bank account, NPWP and SP PKP as label and value. */
const bankBlock =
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

/** Name and website at the foot of every page, page numbers when there's more than one. */
function pageFooters(doc: jsPDF, brand: Brand, t: Labels) {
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

export function simpleQuotePdf(quote: QuotePdf, brand: Brand, options: SimpleOptions) {
  const t = labels[options.language ?? 'en']
  const pal = palette(options.color)
  const doc = newDocument('letter', 'portrait')

  let y = letterhead(doc, brand, pal, t)
  y = heading(
    doc,
    pal,
    t,
    t.quoteTitle,
    [
      ['No.', quote.number],
      [t.issued, t.date(quote.issueDate)],
      [t.validUntil, t.date(quote.validUntil)],
      // A placeholder subject from the IJT import would only repeat the title.
      ...(subjectOf(quote.subject, t) === t.defaultSubject
        ? []
        : ([[t.subject, quote.subject]] as [string, string][])),
    ],
    { ...quote.customer, attention: quote.attention },
    y,
  )

  y = paragraph(doc, t.salutation, y + 24)
  y = paragraph(doc, brand.quoteOpening || t.opening, y + 13)
  y = itemsTable(doc, t, quote.items, quote, y + 10)
  y = row(doc, y, [totalsBlock(doc, totalLines(quote, t))])

  const terms = [
    ...(quote.paymentTerms ? [`${t.payment}: ${quote.paymentTerms}`] : []),
    ...listLines(quote.terms),
  ]
  y = row(doc, y, [bankBlock(doc, brand, t, t.quoteBank), termsBlock(doc, terms, t)], 14)
  y = paragraph(doc, brand.quoteClosing || t.closing, y + 18)
  row(doc, y, [signatureBlock(doc, brand, quote.issueDate, t)], 6)

  pageFooters(doc, brand, t)
  return toBytes(doc)
}

export function simpleInvoicePdf(invoice: ModernInvoicePdf, brand: Brand, options: SimpleOptions) {
  const t = labels[options.language ?? 'en']
  const pal = palette(options.color)
  const doc = newDocument('letter', 'portrait', { italic: true })

  let y = letterhead(doc, brand, pal, t)
  y = heading(
    doc,
    pal,
    t,
    t.invoiceTitle,
    [
      ['No.', invoice.number],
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
  y = row(doc, y, [totalsBlock(doc, invoiceTotals(invoice, t))])
  row(
    doc,
    y,
    [bankBlock(doc, brand, t, t.invoiceBank), signatureBlock(doc, brand, invoice.issueDate, t)],
    16,
  )

  pageFooters(doc, brand, t)
  return toBytes(doc)
}
