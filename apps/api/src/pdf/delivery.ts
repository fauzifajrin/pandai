// Surat jalan, "Klasik" template: the IJT app's delivery-order-pdf-js.ts. The
// letterhead, title and signatures are the same; the table lists the goods with
// their quantity instead of documents with a value.
import type { jsPDF } from 'jspdf'
import { autoTable, type RowInput } from 'jspdf-autotable'
import {
  type Brand,
  content,
  drawSignature,
  idDate,
  lastTableY,
  letter,
  newDocument,
  qty,
  setFont,
  tableCenterX,
  toBytes,
} from './common'
import { drawSideHeader } from './invoice'

export interface DeliveryPdf {
  number: string
  date: string
  customer: { name: string }
  project: { number: string; name: string }
  shipTo: string
  recipientName: string | null
  recipientPhone: string | null
  vehicle: string | null
  driverName: string | null
  notes: string | null
  items: { description: string; qty: string; unit: string; notes: string | null }[]
}

const textColonX = content.x + 55
const textValueX = content.x + 65

function drawMeta(doc: jsPDF, order: DeliveryPdf, startY: number) {
  let y = startY
  setFont(doc, 12, 'bold')
  doc.text('SURAT JALAN', tableCenterX, y, { align: 'center' })
  const titleWidth = doc.getTextWidth('SURAT JALAN')
  doc.setLineWidth(0.8)
  doc.line(tableCenterX - titleWidth / 2, y + 3, tableCenterX + titleWidth / 2, y + 3)

  const row = (label: string, value: string, bold = false) => {
    setFont(doc, 8.5)
    doc.text(label, content.x, y)
    doc.text(':', textColonX, y)
    setFont(doc, 8.5, bold ? 'bold' : 'normal')
    const lines = doc.splitTextToSize(value, content.right - textValueX)
    doc.text(lines, textValueX, y)
    y += (lines.length - 1) * 12
  }

  y += 24
  row('No', order.number, true)
  y += 12
  row('Tanggal', idDate(order.date))
  y += 12
  row('Proyek', `${order.project.number} · ${order.project.name}`)
  const vehicle = [order.vehicle, order.driverName && `Pengemudi ${order.driverName}`]
    .filter(Boolean)
    .join(', ')
  if (vehicle) {
    y += 12
    row('Kendaraan', vehicle)
  }

  y += 24
  setFont(doc, 8.5)
  doc.text('Kepada Yth,', content.x, y)
  y += 12
  setFont(doc, 8.5, 'bold')
  doc.text(order.customer.name, content.x, y)
  setFont(doc, 8.5)
  if (order.recipientName) {
    y += 12
    const phone = order.recipientPhone ? ` (${order.recipientPhone})` : ''
    doc.text(`Attn: ${order.recipientName}${phone}`, content.x, y)
  }
  if (order.shipTo) {
    y += 12
    const address = doc.splitTextToSize(order.shipTo, 260)
    doc.text(address, content.x, y)
    y += (address.length - 1) * 12
  }

  y += 24
  const intro = doc.splitTextToSize(
    'Dengan ini kami kirimkan barang / hasil pekerjaan dengan rincian sebagai berikut:',
    content.width,
  )
  doc.text(intro, content.x, y)
  return y + intro.length * 12 + 10
}

function drawTable(doc: jsPDF, order: DeliveryPdf, startY: number) {
  const body: RowInput[] = order.items.map((item, index) => [
    `${index + 1}.`,
    item.description,
    qty(item.qty),
    item.unit,
    item.notes ?? '',
  ])
  autoTable(doc, {
    startY,
    margin: { left: content.x, right: letter.width - content.right },
    tableWidth: content.width,
    theme: 'grid',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    styles: {
      font: 'DejaVuSans',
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
    },
    bodyStyles: { fillColor: [255, 255, 255] },
    columnStyles: {
      0: { cellWidth: 28, halign: 'center' },
      1: { cellWidth: 240, halign: 'left' },
      2: { cellWidth: 50, halign: 'right' },
      3: { cellWidth: 50, halign: 'center' },
      4: { cellWidth: 100, halign: 'left' },
    },
    head: [['No', 'Uraian Barang / Pekerjaan', 'Qty', 'Satuan', 'Keterangan']],
    body,
  })
}

function drawSignatures(doc: jsPDF, brand: Brand, order: DeliveryPdf) {
  let y = lastTableY(doc, 520) + 34
  const notes = order.notes ? doc.splitTextToSize(`Catatan: ${order.notes}`, content.width) : []
  if (y + notes.length * 12 + 160 > letter.height - 30) {
    doc.addPage('letter', 'portrait')
    y = 70
  }

  setFont(doc, 8.5)
  if (notes.length > 0) {
    doc.text(notes, content.x, y)
    y += notes.length * 12 + 6
  }
  const note = doc.splitTextToSize(
    'Barang / pekerjaan tersebut telah diterima dalam kondisi baik dan sesuai rincian di atas.',
    content.width,
  )
  doc.text(note, content.x, y)
  y += note.length * 12 + 28

  const col1 = content.x + content.width / 6
  const col2 = content.x + content.width / 2
  const col3 = content.x + (content.width * 5) / 6
  doc.text('Diterima oleh,', col1, y, { align: 'center' })
  doc.text('Dikirim oleh,', col2, y, { align: 'center' })
  doc.text('Hormat kami,', col3, y, { align: 'center' })
  drawSignature(doc, brand, col3, y + 5, { w: 90, h: 60 })

  doc.line(col1 - 45, y + 72, col1 + 45, y + 72)
  doc.line(col2 - 45, y + 72, col2 + 45, y + 72)
  if (order.driverName) doc.text(order.driverName, col2, y + 84, { align: 'center' })
  setFont(doc, 8.5, 'bold')
  doc.text(`( ${brand.signerName || '                    '} )`, col3, y + 78, { align: 'center' })
  setFont(doc, 8)
  if (brand.signerTitle) doc.text(brand.signerTitle, col3, y + 90, { align: 'center' })
}

export function deliveryPdf(order: DeliveryPdf, brand: Brand) {
  const doc = newDocument('letter', 'portrait')
  const y = drawSideHeader(doc, brand, { website: false })
  doc.setDrawColor(0, 0, 0)
  doc.setLineWidth(0.8)
  doc.line(content.x, y + 10, content.right, y + 10)
  const tableY = drawMeta(doc, order, y + 32)
  drawTable(doc, order, tableY)
  drawSignatures(doc, brand, order)
  return toBytes(doc)
}
