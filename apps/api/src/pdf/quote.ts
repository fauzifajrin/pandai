// Penawaran, "Klasik" template: a port of the IJT app's quotation-pdf-js.ts.
import { quoteTextDefaults, type TaxMode } from '@fabrikasi/core'
import type { jsPDF } from 'jspdf'
import { autoTable, type CellDef, type RowInput, type UserOptions } from 'jspdf-autotable'
import {
  type Brand,
  content,
  drawImage,
  drawSignature,
  idDate,
  itemText,
  lastTableY,
  letter,
  listLines,
  money,
  newDocument,
  percent,
  qty,
  setFont,
  tableCenterX,
  toBytes,
} from './common'

export interface PdfLine {
  description: string
  details: string | null
  qty: string
  unit: string
  unitPrice: string
  discount: string | null
  amount: string
}

/** Money totals of a quote or invoice, as stored. */
export interface PdfTotals {
  taxMode: TaxMode
  taxRate: string
  subtotal: string
  discount: string
  taxBase: string
  tax: string
  total: string
}

export interface QuotePdf extends PdfTotals {
  number: string
  issueDate: string
  validUntil: string
  subject: string
  attention: string | null
  customer: { name: string; address: string | null }
  paymentTerms: string | null
  terms: string | null
  items: PdfLine[]
}

const textColonX = content.x + 35
const textValueX = content.x + 45

/** The quote letterhead: short lines centered on the page, the address beside the logo. */
function drawHeader(doc: jsPDF, brand: Brand) {
  const logoW = 64
  const logoX = content.x + 4
  drawImage(doc, brand.logo, { x: logoX, y: 42, w: logoW, h: 50 })

  const pageCenterX = letter.width / 2
  const logoRightEdge = logoX + logoW + 10
  const longLineCenterX = (logoRightEdge + content.right) / 2
  const longLineMaxWidth = content.right - logoRightEdge

  let y = 50
  setFont(doc, 14, 'bold')
  doc.text(brand.name, pageCenterX, y, { align: 'center' })

  setFont(doc, 8)
  if (brand.tagline) {
    y += 12
    doc.text(brand.tagline, pageCenterX, y, { align: 'center' })
  }
  if (brand.address) {
    y += 12
    const lines = doc.splitTextToSize(`Workshop : ${oneLine(brand.address)}`, longLineMaxWidth)
    doc.text(lines, longLineCenterX, y, { align: 'center' })
    y += Math.max(0, lines.length - 1) * 10
  }
  if (brand.email) {
    y += 12
    doc.text(`E - mail : ${brand.email}`, pageCenterX, y, { align: 'center' })
  }
  if (brand.website) {
    y += 12
    doc.text(brand.website, pageCenterX, y, { align: 'center' })
  }
  if (brand.contact) {
    y += 12
    doc.text(`CP. : ${brand.contact}`, pageCenterX, y, { align: 'center' })
  }

  y = Math.max(y + 12, 98)
  doc.setLineWidth(0.6)
  doc.line(content.x, y, content.right, y)
  return y
}

export const oneLine = (text: string) => text.replace(/\s*\r?\n\s*/g, ', ')

/** "Di Jl. Raya …" is printed as its own line, so a leading "di" in the address goes. */
export const cleanAddress = (address: string) =>
  oneLine(address)
    .replace(/^\s*di\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .trim()

function drawMeta(doc: jsPDF, brand: Brand, quote: QuotePdf, startY: number) {
  let y = startY + 22
  setFont(doc, 10, 'bold')
  doc.text('QUOTATION', tableCenterX, y, { align: 'center' })
  doc.line(tableCenterX - 35, y + 3, tableCenterX + 35, y + 3)

  y += 24
  setFont(doc, 8.5)
  doc.text('No.', content.x, y)
  doc.text(':', textColonX, y)
  setFont(doc, 8.5, 'bold')
  doc.text(quote.number, textValueX, y)

  y += 12
  setFont(doc, 8.5)
  doc.text('Tgl', content.x, y)
  doc.text(':', textColonX, y)
  doc.text(idDate(quote.issueDate), textValueX, y)

  y += 12
  doc.text('Hal.', content.x, y)
  doc.text(':', textColonX, y)
  setFont(doc, 8.5, 'bold')
  const subject = doc.splitTextToSize(
    quote.subject || 'PENAWARAN HARGA',
    content.right - textValueX,
  )
  doc.text(subject, textValueX, y)
  y += (subject.length - 1) * 12

  y += 24
  setFont(doc, 8.5)
  doc.text('Kepada Yth,', content.x, y)

  y += 12
  setFont(doc, 8.5, 'bold')
  doc.text(quote.customer.name, content.x, y)

  setFont(doc, 8.5)
  if (quote.attention) {
    y += 12
    doc.text(`Attn: ${quote.attention}`, content.x, y)
  }
  if (quote.customer.address) {
    y += 12
    doc.text('Di', content.x, y)
    y += 11
    const address = doc.splitTextToSize(cleanAddress(quote.customer.address), 360)
    doc.text(address, content.x, y, { lineHeightFactor: 1.15 })
    y += (address.length - 1) * 10
  }

  y += 24
  doc.text('Dengan hormat,', content.x, y)
  y += 14
  const opening = doc.splitTextToSize(
    brand.quoteOpening || quoteTextDefaults.opening,
    content.width,
  )
  doc.text(opening, content.x, y)
  y += (opening.length - 1) * 12

  return y + 10
}

export function tableHead(): RowInput[] {
  return [
    [
      { content: 'NO.', rowSpan: 2, styles: { valign: 'middle' } },
      { content: 'DESCRIPTION', rowSpan: 2, styles: { valign: 'middle' } },
      { content: 'UNIT', rowSpan: 2, styles: { valign: 'middle' } },
      { content: 'VOL', rowSpan: 2, styles: { valign: 'middle' } },
      { content: 'PRICE ( Rp )', colSpan: 2, styles: { halign: 'center' } },
    ],
    [
      { content: 'UNIT', styles: { halign: 'center' } },
      { content: 'AMOUNT', styles: { halign: 'center' } },
    ],
  ]
}

const hasDiscount = (totals: PdfTotals) => Number(totals.discount) > 0

/**
 * Item rows. With a discount, AMOUNT shows unit × vol so each row adds up, and
 * the discount gets its own total row.
 */
export function itemRows(items: PdfLine[], totals: PdfTotals): RowInput[] {
  const discounted = hasDiscount(totals)
  return items.map((item, index) => [
    `${index + 1}.`,
    itemText(item),
    item.unit,
    qty(item.qty),
    money(item.unitPrice),
    money(discounted ? Number(item.amount) + Number(item.discount ?? 0) : item.amount),
  ])
}

/** Label and value of each total row, down to the grand total. */
export function totalRows(totals: PdfTotals): [string, string][] {
  const rows: [string, string][] = []
  if (hasDiscount(totals)) {
    rows.push(['Jumlah', money(Number(totals.subtotal) + Number(totals.discount))])
    rows.push(['Diskon', `-${money(totals.discount)}`])
  }
  rows.push(['Total', money(totals.subtotal)])
  if (totals.taxMode === 'none') return rows
  if (totals.taxMode === 'ppn_dpp_nilai_lain') rows.push(['DPP Nilai Lain', money(totals.taxBase)])
  rows.push([`PPN ${percent(totals.taxRate)}`, money(totals.tax)])
  rows.push(['Grand Total', money(totals.total)])
  return rows
}

function totalBlankCell(rowIndex: number): CellDef {
  return {
    content: '',
    colSpan: 4,
    styles: {
      lineWidth: { top: rowIndex === 0 ? 0.6 : 0, right: 0, bottom: 0, left: 0 },
      cellPadding: 0,
    },
  }
}

const totalCell = (text: string, rightPadding: number): CellDef => ({
  content: text,
  styles: {
    fontStyle: 'bold',
    halign: 'right',
    lineWidth: 0.6,
    cellPadding: { top: 4, right: rightPadding, bottom: 4, left: 4 },
  },
})

/** The grid shared by the quote and invoice: borders, padding and column widths. */
export const gridTable: UserOptions = {
  margin: { left: content.x, right: letter.width - content.right },
  tableWidth: content.width,
  theme: 'grid',
  showHead: 'firstPage',
  rowPageBreak: 'avoid',
  styles: {
    font: 'DejaVuSans',
    fontStyle: 'normal',
    fontSize: 8,
    textColor: 0,
    lineColor: 0,
    lineWidth: 0.6,
    cellPadding: { top: 4, right: 4, bottom: 4, left: 4 },
    valign: 'middle',
    overflow: 'linebreak',
  },
  headStyles: {
    font: 'DejaVuSans',
    fontStyle: 'bold',
    fillColor: [255, 255, 255],
    textColor: 0,
    halign: 'center',
    valign: 'middle',
    cellPadding: { top: 4, right: 4, bottom: 4, left: 4 },
  },
  columnStyles: {
    0: { cellWidth: 30, halign: 'center' },
    1: { cellWidth: 208, halign: 'left' },
    2: { cellWidth: 35, halign: 'center' },
    3: { cellWidth: 35, halign: 'right' },
    4: { cellWidth: 80, halign: 'right' },
    5: { cellWidth: 80, halign: 'right' },
  },
}

function drawTable(doc: jsPDF, quote: QuotePdf, startY: number) {
  const body = itemRows(quote.items, quote)
  totalRows(quote).forEach(([label, value], index) => {
    body.push([totalBlankCell(index), totalCell(label, 6), totalCell(value, 4)])
  })
  autoTable(doc, { ...gridTable, startY, head: tableHead(), body })
}

/**
 * Terms printed on the quote: validity, payment, then the quote's own list.
 * When the tenant's own terms already say how long the quote holds, their
 * wording is kept instead of a second validity line.
 */
export function quoteTerms(quote: QuotePdf) {
  const own = listLines(quote.terms)
  const validity = own.some((line) => /\bberlaku\b/i.test(line))
    ? []
    : [`Penawaran berlaku sampai ${idDate(quote.validUntil)}`]
  return [...validity, ...(quote.paymentTerms ? [`Pembayaran: ${quote.paymentTerms}`] : []), ...own]
}

function drawFooter(doc: jsPDF, brand: Brand, quote: QuotePdf) {
  let y = lastTableY(doc, 590) + 16
  // The footer needs about 190pt.
  if (y > 560) {
    doc.addPage('letter', 'portrait')
    y = 60
  }

  setFont(doc, 8)
  const rows: [string, string][] = [
    ...(brand.bankAccountNumber
      ? ([
          ['Rek.', brand.bankName],
          ['A/N', brand.bankAccountName || brand.name],
          ['No.', brand.bankAccountNumber],
        ] as [string, string][])
      : []),
    ['NPWP', brand.npwp],
    ['SP PKP', brand.pkpNumber],
  ]
  let rowY = y
  for (const [label, value] of rows) {
    if (!value) continue
    doc.text(label, content.x, rowY)
    doc.text(':', textColonX, rowY)
    doc.text(value, textValueX, rowY)
    rowY += 12
  }
  if (brand.pkpNumber && brand.pkpDate) doc.text(`TGL ${idDate(brand.pkpDate)}`, textValueX, rowY)

  const terms = quoteTerms(quote)
  const termsNoX = content.x + 265
  const termsTextX = content.x + 285
  doc.text('Syarat dan Ketentuan :', content.x + 230, y)
  let termY = y + 16
  terms.forEach((term, index) => {
    doc.text(`${index + 1}.`, termsNoX, termY, { align: 'right' })
    const lines = doc.splitTextToSize(term, content.right - termsTextX)
    doc.text(lines, termsTextX, termY)
    termY += lines.length * 12
  })

  const closingY = Math.max(y + 70, termY + 8)
  const closing = doc.splitTextToSize(
    brand.quoteClosing || quoteTextDefaults.closing,
    content.width,
  )
  doc.text(closing, content.x, closingY)

  let signY = closingY + closing.length * 12 + 24
  if (signY + 100 > letter.height - 30) {
    doc.addPage('letter', 'portrait')
    signY = 60
  }
  drawSignatureBlock(doc, brand, content.right - 60, signY, 'Hormat Kami,')
}

/** "Hormat Kami," then the signature, the signer's name underlined and their title. */
export function drawSignatureBlock(
  doc: jsPDF,
  brand: Brand,
  centerX: number,
  signY: number,
  title: string,
) {
  setFont(doc, 8)
  doc.text(title, centerX, signY, { align: 'center' })
  drawSignature(doc, brand, centerX, signY + 5, { w: 90, h: 65 })

  setFont(doc, 8, 'bold')
  if (brand.signerName) {
    doc.text(brand.signerName, centerX, signY + 80, { align: 'center' })
  }
  const half = Math.max(30, doc.getTextWidth(brand.signerName) / 2)
  doc.line(centerX - half, signY + 82, centerX + half, signY + 82)
  setFont(doc, 8)
  if (brand.signerTitle) doc.text(brand.signerTitle, centerX, signY + 92, { align: 'center' })
}

export function quotePdf(quote: QuotePdf, brand: Brand) {
  const doc = newDocument('letter', 'portrait')
  const headerY = drawHeader(doc, brand)
  const tableY = drawMeta(doc, brand, quote, headerY)
  drawTable(doc, quote, tableY)
  drawFooter(doc, brand, quote)
  return toBytes(doc)
}
