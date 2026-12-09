// Purchase order, "Klasik" template: the IJT app's purchase-order-pdf-js.ts.
// Letterhead, underlined title, "Kepada Yth," to the vendor, the goods table
// with weight and price per kg, terms as bullets and the two signatures. Lines
// priced per piece leave the kg columns empty.
import type { jsPDF } from 'jspdf'
import { autoTable, type RowInput } from 'jspdf-autotable'
import {
  type Brand,
  content,
  drawSignature,
  idDate,
  lastTableY,
  letter,
  listLines,
  moneyDot,
  newDocument,
  percent,
  qty,
  setFont,
  tableCenterX,
  toBytes,
} from './common'
import { drawSideHeader } from './invoice'

export interface PurchasePdf {
  number: string
  issueDate: string
  expectedDate: string | null
  vendorSnapshot: { name: string; address: string | null; contactName: string | null }
  project: { number: string; name: string } | null
  taxRate: string
  subtotal: string
  tax: string
  total: string
  terms: string | null
  notes: string | null
  items: {
    description: string
    basis: 'unit' | 'kg'
    qty: string
    unit: string
    weightPerUnit: string | null
    unitPrice: string
    amount: string
  }[]
}

const textColonX = content.x + 55
const textValueX = content.x + 65

function drawMeta(doc: jsPDF, brand: Brand, po: PurchasePdf, startY: number) {
  let y = startY
  setFont(doc, 12, 'bold')
  doc.text('PURCHASE ORDER', tableCenterX, y, { align: 'center' })
  const titleWidth = doc.getTextWidth('PURCHASE ORDER')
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
  row('No', po.number, true)
  y += 12
  row('Tanggal', idDate(po.issueDate))
  if (po.expectedDate) {
    y += 12
    row('Dikirim', `Paling lambat ${idDate(po.expectedDate)}`)
  }
  if (po.project) {
    y += 12
    row('Proyek', `${po.project.number} · ${po.project.name}`)
  }

  y += 24
  setFont(doc, 8.5)
  doc.text('Kepada Yth,', content.x, y)
  y += 12
  setFont(doc, 8.5, 'bold')
  doc.text(po.vendorSnapshot.name, content.x, y)
  setFont(doc, 8.5)
  if (po.vendorSnapshot.contactName) {
    y += 12
    doc.text(`Attn: ${po.vendorSnapshot.contactName}`, content.x, y)
  }
  if (po.vendorSnapshot.address) {
    y += 12
    const address = doc.splitTextToSize(po.vendorSnapshot.address, 260)
    doc.text(address, content.x, y)
    y += (address.length - 1) * 12
  }

  y += 24
  doc.text('Dengan Hormat,', content.x, y)
  y += 12
  const intro = doc.splitTextToSize(
    `Kami dari ${brand.name} bermaksud melakukan pemesanan barang dengan rincian sebagai berikut :`,
    content.width,
  )
  doc.text(intro, content.x, y)
  return y + intro.length * 12 + 4
}

function drawTable(doc: jsPDF, po: PurchasePdf, startY: number) {
  const body: RowInput[] = po.items.map((item, index) => {
    const perKg = item.basis === 'kg'
    const piecePrice = perKg
      ? Number(item.unitPrice) * Number(item.weightPerUnit ?? 0)
      : Number(item.unitPrice)
    return [
      `${index + 1}`,
      item.description,
      `${qty(item.qty)} ${item.unit}`,
      perKg ? `${qty(item.weightPerUnit ?? 0)} Kg` : '',
      perKg ? moneyDot(item.unitPrice) : '',
      moneyDot(piecePrice),
      moneyDot(item.amount),
    ]
  })
  const totalRow = (label: string, value: string): RowInput => [
    { content: label, colSpan: 6, styles: { halign: 'center', fontStyle: 'bold' } },
    { content: value, styles: { halign: 'right', fontStyle: 'bold' } },
  ]
  const taxed = Number(po.tax) > 0
  if (taxed) {
    body.push(totalRow('SUB TOTAL', moneyDot(po.subtotal)))
    body.push(totalRow(`PPN ${percent(po.taxRate)}`, moneyDot(po.tax)))
  }
  body.push(totalRow('GRAND TOTAL', moneyDot(po.total)))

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
      lineColor: [150, 150, 150],
      lineWidth: 0.5,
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
      0: { cellWidth: 25, halign: 'center' },
      1: { cellWidth: 143, halign: 'left' },
      2: { cellWidth: 45, halign: 'center' },
      3: { cellWidth: 55, halign: 'right' },
      4: { cellWidth: 60, halign: 'right' },
      5: { cellWidth: 60, halign: 'right' },
      6: { cellWidth: 80, halign: 'right' },
    },
    head: [['No', 'Item Name', 'QTY', 'Berat/BTG', 'Harga/KG', 'Harga/BTG', 'Total']],
    body,
  })
}

function drawClosing(doc: jsPDF, brand: Brand, po: PurchasePdf) {
  let y = lastTableY(doc, 520) + 20
  const terms = listLines(po.terms).flatMap((term) => doc.splitTextToSize(term, content.width - 45))
  const notes = po.notes ? doc.splitTextToSize(`Catatan: ${po.notes}`, content.width) : []
  const closing = doc.splitTextToSize(
    'Demikian PO ini kami sampaikan. Mohon diproses sesuai dengan ketentuan yang telah disepakati.',
    content.width,
  )
  const needed = (terms.length + notes.length + closing.length) * 12 + 170
  if (y + needed > letter.height - 30) {
    doc.addPage('letter', 'portrait')
    y = 70
  }

  setFont(doc, 8.5)
  for (const term of listLines(po.terms)) {
    const lines = doc.splitTextToSize(term, content.width - 45)
    doc.circle(content.x + 35, y - 3, 1.5, 'F')
    doc.text(lines, content.x + 45, y)
    y += lines.length * 12
  }
  if (notes.length > 0) {
    y += 6
    doc.text(notes, content.x, y)
    y += notes.length * 12
  }
  y += 15
  doc.text(closing, content.x, y)
  y += closing.length * 12 + 28

  const left = content.x + content.width * 0.25
  const right = content.x + content.width * 0.75
  doc.text('Disetujui Oleh,', left, y, { align: 'center' })
  doc.text(po.vendorSnapshot.name, left, y + 12, { align: 'center' })
  doc.text('Dibuat oleh,', right, y, { align: 'center' })
  doc.text(brand.name, right, y + 12, { align: 'center' })
  drawSignature(doc, brand, right, y + 15, { w: 90, h: 60 })

  setFont(doc, 8.5, 'bold')
  const vendorSigner = po.vendorSnapshot.contactName || '                    '
  doc.text(`( ${vendorSigner} )`, left, y + 84, { align: 'center' })
  doc.text(`( ${brand.signerName || '                    '} )`, right, y + 84, { align: 'center' })
  setFont(doc, 8)
  if (brand.signerTitle) doc.text(brand.signerTitle, right, y + 96, { align: 'center' })
}

export function purchasePdf(po: PurchasePdf, brand: Brand) {
  const doc = newDocument('letter', 'portrait')
  const y = drawSideHeader(doc, brand, { website: false })
  doc.setDrawColor(0, 0, 0)
  doc.setLineWidth(0.8)
  doc.line(content.x, y + 10, content.right, y + 10)
  const tableY = drawMeta(doc, brand, po, y + 32)
  drawTable(doc, po, tableY)
  drawClosing(doc, brand, po)
  return toBytes(doc)
}
