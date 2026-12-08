// Invoice, "Klasik" template: a port of the IJT app's invoice-pdf-js.ts.
import { terbilang } from '@fabrikasi/core'
import type { jsPDF } from 'jspdf'
import { autoTable, type RowInput } from 'jspdf-autotable'
import {
  type Brand,
  bankRows,
  content,
  drawImage,
  idDate,
  lastTableY,
  letter,
  money,
  newDocument,
  percent,
  setFont,
  tableCenterX,
  toBytes,
} from './common'
import {
  drawSignatureBlock,
  gridTable,
  itemRows,
  oneLine,
  type PdfLine,
  type PdfTotals,
  tableHead,
  totalRows,
} from './quote'

export interface InvoicePdf extends PdfTotals {
  number: string
  issueDate: string
  attention: string | null
  customer: { name: string; address: string | null }
  notes: string | null
  retentionPercent: string | null
  retention: string
  amountDue: string
  items: PdfLine[]
}

const textColonX = content.x + 45
const textValueX = content.x + 55

/**
 * The letterhead shared by the invoice and surat jalan: every line centered
 * between the logo and the right edge.
 */
export function drawSideHeader(doc: jsPDF, brand: Brand, { website = true } = {}) {
  const logoW = 64
  drawImage(doc, brand.logo, { x: content.x + 4, y: 42, w: logoW, h: 50 })
  const logoRightEdge = content.x + 4 + logoW + 10
  const centerX = (logoRightEdge + content.right) / 2
  const maxWidth = content.right - logoRightEdge

  let y = 50
  setFont(doc, 14, 'bold')
  doc.text(brand.name, centerX, y, { align: 'center' })

  setFont(doc, 8)
  const line = (text: string) => {
    y += 12
    const lines = doc.splitTextToSize(text, maxWidth)
    doc.text(lines, centerX, y, { align: 'center' })
    y += (lines.length - 1) * 10
  }
  if (brand.tagline) line(brand.tagline)
  if (brand.address) line(`Workshop : ${oneLine(brand.address)}`)
  if (brand.email) line(`E - mail : ${brand.email}`)
  if (website && brand.website) line(brand.website)
  if (brand.contact) line(`CP. : ${brand.contact}`)
  return Math.max(y, 86)
}

function drawMeta(doc: jsPDF, invoice: InvoicePdf, startY: number) {
  let y = startY + 22
  setFont(doc, 10, 'bold')
  doc.text('INVOICE', tableCenterX, y, { align: 'center' })

  y += 24
  setFont(doc, 8.5)
  doc.text('No.', content.x, y)
  doc.text(':', textColonX, y)
  setFont(doc, 8.5, 'bold')
  doc.text(invoice.number, textValueX, y)

  y += 12
  setFont(doc, 8.5)
  doc.text('Tgl', content.x, y)
  doc.text(':', textColonX, y)
  doc.text(idDate(invoice.issueDate), textValueX, y)

  if (invoice.notes) {
    y += 12
    doc.text('Catatan', content.x, y)
    doc.text(':', textColonX, y)
    const notes = doc.splitTextToSize(invoice.notes, content.width - (textValueX - content.x))
    doc.text(notes, textValueX, y)
    y += (notes.length - 1) * 12
  }

  y += 24
  doc.text('Kepada Yth,', content.x, y)
  y += 12
  setFont(doc, 8.5, 'bold')
  doc.text(invoice.customer.name, content.x, y)

  setFont(doc, 8.5)
  if (invoice.attention) {
    y += 12
    doc.text(`Attn: ${invoice.attention}`, content.x, y)
  }
  if (invoice.customer.address) {
    const address = doc.splitTextToSize(invoice.customer.address, 250)
    y += 12
    doc.text(address, content.x, y)
    y += (address.length - 1) * 12
  }
  return y + 24
}

const hasRetention = (invoice: InvoicePdf) => Number(invoice.retention) > 0

function drawTable(doc: jsPDF, invoice: InvoicePdf, startY: number) {
  const body: RowInput[] = itemRows(invoice.items, invoice)
  // Words for what the customer pays now, inside the grid below the last item.
  body.push([
    {
      content: `Terbilang : ${terbilang(invoice.amountDue)}`,
      colSpan: 6,
      styles: {
        fontStyle: 'bold',
        halign: 'left',
        cellPadding: { top: 4, right: 6, bottom: 4, left: 6 },
      },
    },
  ])
  autoTable(doc, { ...gridTable, startY, head: tableHead(), body })
}

/** Totals in a bordered box on the right, below the table. */
function drawTotalsBox(doc: jsPDF, invoice: InvoicePdf) {
  const rows = totalRows(invoice)
  if (hasRetention(invoice)) {
    const label = invoice.retentionPercent
      ? `Retensi ${percent(invoice.retentionPercent)}`
      : 'Retensi'
    rows.push([label, `-${money(invoice.retention)}`])
    rows.push(['Jumlah Tagihan', money(invoice.amountDue)])
  }

  const boxW = 190
  const boxX = content.right - boxW
  let boxY = lastTableY(doc, 590) + 8
  const rowH = 18
  const boxH = rows.length * rowH + 4
  if (boxY + boxH > letter.height - 40) {
    doc.addPage('letter', 'portrait')
    boxY = 60
  }

  doc.setDrawColor(0, 0, 0)
  doc.setLineWidth(0.6)
  doc.rect(boxX, boxY, boxW, boxH)
  rows.forEach(([label, value], index) => {
    const rowY = boxY + 2 + index * rowH
    setFont(doc, 8.5, 'bold')
    doc.text(label, boxX + 6, rowY + rowH / 2 + 3)
    doc.text(value, boxX + boxW - 6, rowY + rowH / 2 + 3, { align: 'right' })
    if (index < rows.length - 1) {
      doc.setLineWidth(0.3)
      doc.line(boxX, rowY + rowH, boxX + boxW, rowY + rowH)
    }
  })
  return boxY + boxH
}

function drawFooter(doc: jsPDF, brand: Brand, totalsBottomY: number) {
  // Below the totals box, so the signature never runs into it.
  let y = totalsBottomY + 16
  if (y > 600) {
    doc.addPage('letter', 'portrait')
    y = 60
  }

  const rows = bankRows(brand, { bank: 'Bank', branch: 'Cabang', number: 'Acc. No.', name: 'A/N' })
  if (rows.length > 0) {
    setFont(doc, 8.5, 'bold')
    doc.text('Pembayaran dapat ditransfer ke rekening :', content.x, y)
    rows.forEach(([label, value], index) => {
      const rowY = y + 14 + index * 12
      setFont(doc, 8.5, 'bold')
      doc.text(label, content.x, rowY)
      setFont(doc, 8.5)
      doc.text(':', content.x + 50, rowY)
      setFont(doc, 8.5, 'bold')
      doc.text(value, content.x + 60, rowY)
    })
  }
  drawSignatureBlock(doc, brand, content.right - 60, y + 14, 'Hormat Kami,')
}

export function invoicePdf(invoice: InvoicePdf, brand: Brand) {
  const doc = newDocument('letter', 'portrait')
  let y = drawSideHeader(doc, brand)
  y += 12
  doc.setLineWidth(0.6)
  doc.line(content.x, y, content.right, y)
  const tableY = drawMeta(doc, invoice, y)
  drawTable(doc, invoice, tableY)
  const totalsBottomY = drawTotalsBox(doc, invoice)
  drawFooter(doc, brand, totalsBottomY)
  return toBytes(doc)
}
