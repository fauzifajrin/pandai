// Kwitansi, surat jalan, BAST and purchase order in the "Simple" template
// (FR-PDF-5), built from the pieces of the Simple quote and invoice: the
// letterhead with the accent rule, the accent title, thin grey grids and the
// page footer. Labels follow the tenant's language; what people wrote
// themselves (items, notes, terms) is printed as they wrote it.
import { amountInWords, bastOpening, bastStatement, type DocumentLanguage } from '@fabrikasi/core'
import type { jsPDF } from 'jspdf'
import { autoTable, type CellHookData, type RowInput } from 'jspdf-autotable'
import type { BastPdf } from './bast'
import {
  type Brand,
  bankRows,
  drawImage,
  drawSignature,
  FONT,
  lastTableY,
  listLines,
  moneyDot,
  newDocument,
  percent,
  qty,
  setFont,
  toBytes,
} from './common'
import type { DeliveryPdf } from './delivery'
import type { PurchasePdf } from './purchase'
import { oneLine } from './quote'
import type { ReceiptPdf } from './receipt'
import {
  accentColors,
  type Block,
  cellPad,
  contentBottom,
  continuedTop,
  fill,
  font,
  gridLine,
  half,
  headFill,
  heading,
  ink,
  type Labels,
  left,
  letterhead,
  muted,
  page,
  pageFooters,
  paragraph,
  right,
  row,
  simpleLabels,
  stroke,
  totalsBlock,
  width,
  wrap,
} from './simple'

const enWeekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' })

const docLabels = {
  en: {
    receiptTitle: 'RECEIPT',
    receivedFrom: 'Received from',
    inWords: 'Amount in words',
    forPayment: 'For payment of',
    amount: 'Amount',
    receiptBank: 'Payment can be transferred to',
    receiptWords: (receipt: ReceiptPdf) => amountInWords(receipt.amount),

    deliveryTitle: 'DELIVERY ORDER',
    project: 'Project',
    vehicle: 'Vehicle',
    driver: (name: string) => `driver ${name}`,
    deliveryIntro: 'Please receive the following goods / work:',
    deliveryHead: ['No', 'Description', 'Qty', 'Unit', 'Notes'],
    deliveryReceived: 'The goods / work above have been received in good condition, as listed.',
    receivedBy: 'Received by,',
    deliveredBy: 'Delivered by,',

    bastTitle: 'HANDOVER CERTIFICATE',
    scope: 'Scope of work',
    reference: 'Reference',
    bastOpening: (date: string, t: Labels) =>
      `On ${enWeekday.format(new Date(`${date}T00:00:00Z`))}, ${t.date(date)}, we the undersigned:`,
    firstParty: 'FIRST PARTY',
    secondParty: 'SECOND PARTY',
    bastStatement: ({ scopeOfWork, progress }: { scopeOfWork: string; progress: number }) =>
      `The FIRST PARTY and the SECOND PARTY have jointly inspected the site for ${scopeOfWork}, ` +
      `completed to ${progress}% and in good condition. The SECOND PARTY hereby hands the work ` +
      'over to the FIRST PARTY, and the FIRST PARTY accepts it in accordance with the ' +
      'specifications agreed beforehand.',
    bastClosing: 'This certificate is made to be used as required.',
    approvedBy: 'Approved by,',
    preparedBy: 'Prepared by,',

    purchaseTitle: 'PURCHASE ORDER',
    deliverBy: 'Deliver by',
    purchaseIntro: (_company: string) => 'We would like to order the following goods:',
    purchaseHead: ['No', 'Item', 'Qty', 'Weight/pc', 'Price/kg', 'Price/pc', 'Amount'],
    purchaseTerms: 'Terms',
    purchaseClosing: 'Please process this order according to the agreed terms.',
    orderedBy: 'Ordered by,',
  },
  id: {
    receiptTitle: 'KWITANSI',
    receivedFrom: 'Sudah terima dari',
    inWords: 'Terbilang',
    forPayment: 'Untuk pembayaran',
    amount: 'Jumlah',
    receiptBank: 'Pembayaran dapat ditransfer ke',
    receiptWords: (receipt: ReceiptPdf) => receipt.terbilang,

    deliveryTitle: 'SURAT JALAN',
    project: 'Proyek',
    vehicle: 'Kendaraan',
    driver: (name: string) => `pengemudi ${name}`,
    deliveryIntro:
      'Dengan ini kami kirimkan barang / hasil pekerjaan dengan rincian sebagai berikut:',
    deliveryHead: ['No', 'Uraian barang / pekerjaan', 'Qty', 'Satuan', 'Keterangan'],
    deliveryReceived:
      'Barang / pekerjaan tersebut telah diterima dalam kondisi baik dan sesuai rincian di atas.',
    receivedBy: 'Diterima oleh,',
    deliveredBy: 'Dikirim oleh,',

    bastTitle: 'BERITA ACARA SERAH TERIMA',
    scope: 'Lingkup pekerjaan',
    reference: 'Referensi',
    bastOpening: (date: string, _t: Labels) =>
      `${bastOpening(date)}, kami yang bertanda tangan di bawah ini:`,
    firstParty: 'PIHAK PERTAMA',
    secondParty: 'PIHAK KEDUA',
    bastStatement,
    bastClosing: 'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',
    approvedBy: 'Disetujui oleh,',
    preparedBy: 'Dibuat oleh,',

    purchaseTitle: 'PURCHASE ORDER',
    deliverBy: 'Batas kirim',
    purchaseIntro: (company: string) =>
      `Kami dari ${company} bermaksud melakukan pemesanan barang dengan rincian sebagai berikut:`,
    purchaseHead: ['No', 'Nama barang', 'Qty', 'Berat/btg', 'Harga/kg', 'Harga/btg', 'Jumlah'],
    purchaseTerms: 'Ketentuan',
    purchaseClosing:
      'Demikian PO ini kami sampaikan. Mohon diproses sesuai dengan ketentuan yang telah disepakati.',
    orderedBy: 'Dibuat oleh,',
  },
} satisfies Record<DocumentLanguage, unknown>

type DocLabels = (typeof docLabels)['en']

/** Labels, accent and a new document with its PDF title set. */
function start(
  brand: Brand,
  title: (d: DocLabels) => string,
  number: string,
  format: 'letter' | 'a5' = 'letter',
) {
  const t = simpleLabels[brand.language]
  const d = docLabels[brand.language]
  const accent = accentColors(brand.color)
  const doc = newDocument(format, format === 'a5' ? 'landscape' : 'portrait', { italic: true })
  doc.setProperties({ title: `${title(d)} ${number}`, creator: 'Fabrikasi' })
  return { t, d, accent, doc }
}

// ── Grid table ──

interface Column {
  width: number
  align: 'left' | 'center' | 'right'
}

/**
 * A thin grey grid like the Simple quote's. In the `rich` column the first line
 * of each cell is bold and any lines below it are grey.
 */
function gridTable(
  doc: jsPDF,
  head: string[],
  body: string[][],
  columns: Column[],
  startY: number,
  rich: number,
) {
  const textWidth = (columns[rich]?.width ?? 0) - cellPad.left - cellPad.right
  const described = body.map((cells) => {
    const [first = '', ...rest] = (cells[rich] ?? '').split(/\r?\n/).filter(Boolean)
    setFont(doc, 8, 'bold')
    const title = wrap(doc, first, textWidth)
    setFont(doc, 7.5)
    return { title, details: rest.flatMap((line) => wrap(doc, line, textWidth)) }
  })
  const rows: RowInput[] = body.map((cells, index) =>
    cells.map((cell, column) => {
      if (column !== rich) return cell
      const { title, details } = described[index] ?? { title: [], details: [] }
      return [...title, ...details].join('\n')
    }),
  )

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
    head: [head],
    body: rows,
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
    columnStyles: Object.fromEntries(columns.map((column, i) => [i, { cellWidth: column.width }])),
    didParseCell: (data: CellHookData) => {
      data.cell.styles.halign = columns[data.column.index]?.align ?? 'left'
    },
    willDrawCell: (data: CellHookData) => {
      if (data.section === 'body' && data.column.index === rich) data.cell.text = []
    },
    didDrawCell: (data: CellHookData) => {
      const description = described[data.row.index]
      if (data.section !== 'body' || data.column.index !== rich || !description) return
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

// ── Signatures ──

interface Signer {
  /** Centre of the column. */
  x: number
  /** Lines above the signature; an empty string keeps a line free. */
  heading: string[]
  name: string | null
  title?: string | null
  /** Draws this brand's signature and stamp over the line. */
  signature?: Brand
}

/** Signature columns side by side: heading lines, a line to sign on, the name and title. */
const signersBlock =
  (doc: jsPDF, signers: Signer[], columnWidth: number): Block =>
  (top, draw) => {
    font(doc, 8.5)
    const headings = signers.map((signer) =>
      signer.heading.flatMap((line) => (line ? wrap(doc, line, columnWidth) : [''])),
    )
    const lines = Math.max(...headings.map((heading) => heading.length))
    const lastHeadingY = top + 10 + (lines - 1) * 12
    const nameY = lastHeadingY + 74
    if (!draw) return nameY + 15
    signers.forEach((signer, index) => {
      font(doc, 8.5)
      headings[index]?.forEach((line, i) => {
        doc.text(line, signer.x, top + 10 + i * 12, { align: 'center' })
      })
      if (signer.signature) {
        drawSignature(doc, signer.signature, signer.x, lastHeadingY + 4, { w: 84, h: 56 })
      }
      stroke(doc, gridLine)
      doc.setLineWidth(0.5)
      doc.line(signer.x - 62, nameY - 11, signer.x + 62, nameY - 11)
      if (signer.name) {
        font(doc, 8.5, 'bold')
        doc.text(wrap(doc, signer.name, columnWidth)[0] ?? '', signer.x, nameY, {
          align: 'center',
        })
      }
      if (signer.title) {
        font(doc, 7.5, 'normal', muted)
        doc.text(signer.title, signer.x, nameY + 11, { align: 'center' })
      }
    })
    return nameY + 15
  }

/** A titled list, numbered, across the page. */
const listBlock =
  (doc: jsPDF, title: string, items: string[]): Block =>
  (top, draw) => {
    if (items.length === 0) return top
    let y = top + 12
    if (draw) {
      font(doc, 8.5, 'bold')
      doc.text(title, left, y)
    }
    y += 3
    items.forEach((item, index) => {
      font(doc, 8)
      const lines = wrap(doc, item, width - 14)
      y += 12
      if (draw) {
        doc.text(`${index + 1}.`, left, y)
        doc.text(lines, left + 14, y, { lineHeightFactor: 1.3 })
      }
      y += (lines.length - 1) * 10.4
    })
    return y + 4
  }

// ── Kwitansi ──

/** Items joined with dots, a new line starting between items rather than inside one. */
function joinLines(doc: jsPDF, items: string[], maxWidth: number) {
  const lines: string[] = []
  for (const item of items.filter(Boolean)) {
    const last = lines.at(-1)
    const joined = last ? `${last}  ·  ${item}` : item
    if (last && doc.getTextWidth(joined) <= maxWidth) lines[lines.length - 1] = joined
    else lines.push(...wrap(doc, item, maxWidth))
  }
  return lines
}

/** A5 landscape, as kwitansi are printed. */
const a5 = { width: 595, height: 420 }
const rLeft = 32
const rRight = a5.width - 32

export function simpleReceiptPdf(receipt: ReceiptPdf, brand: Brand) {
  const { t, d, accent, doc } = start(brand, (l) => l.receiptTitle, receipt.number, 'a5')

  // Letterhead: logo, name and contact on the left; title and number on the right.
  let x = rLeft
  if (brand.logo) {
    drawImage(doc, brand.logo, { x: rLeft, y: 28, w: 52, h: 40 })
    x = rLeft + 64
  }
  const headWidth = rRight - 160 - x
  let y = 41
  font(doc, 12.5, 'bold')
  doc.text(wrap(doc, brand.name, headWidth)[0] ?? '', x, y)
  font(doc, 7.5, 'normal', muted)
  const online = [brand.email, brand.website, brand.contact ? `${t.contact} ${brand.contact}` : '']
  const contactLines = [
    ...(brand.address ? wrap(doc, oneLine(brand.address), headWidth).slice(0, 2) : []),
    ...joinLines(doc, online, headWidth).slice(0, 2),
  ]
  y += 2
  for (const line of contactLines) {
    y += 10
    doc.text(line, x, y)
  }

  font(doc, 20, 'bold', accent.title)
  doc.text(d.receiptTitle, rRight, 47, { align: 'right' })
  font(doc, 9, 'bold')
  doc.text(receipt.number, rRight, 63, { align: 'right' })
  const numberWidth = doc.getTextWidth(receipt.number)
  font(doc, 8, 'normal', muted)
  doc.text(t.number, rRight - numberWidth - 4, 63, { align: 'right' })

  y = Math.max(y + 12, 80)
  stroke(doc, accent.rule)
  doc.setLineWidth(1.5)
  doc.line(rLeft, y, rRight, y)

  // Who paid and what for, a label over each value.
  const fieldWidth = rRight - rLeft
  y += 26
  font(doc, 7.5, 'normal', muted)
  doc.text(d.receivedFrom, rLeft, y)
  font(doc, 14, 'bold')
  const payer = wrap(doc, receipt.receivedFrom, fieldWidth).slice(0, 2)
  doc.text(payer, rLeft, y + 16, { lineHeightFactor: 1.2 })
  y += 16 + (payer.length - 1) * 16.8 + 24
  font(doc, 7.5, 'normal', muted)
  doc.text(d.forPayment, rLeft, y)
  font(doc, 10)
  const purpose = wrap(doc, receipt.purpose, fieldWidth).slice(0, 3)
  doc.text(purpose, rLeft, y + 14, { lineHeightFactor: 1.35 })
  const fieldsEnd = y + 14 + (purpose.length - 1) * 13.5 + 4

  // The signature block sits on the bottom margin; the amount panel takes the
  // middle of the space left between it and the fields. When long text leaves
  // too little room, the gaps close up and the signature gets smaller.
  const pageBottom = a5.height - 28
  const footerText = 12 + 4 + 6 + 11 + 11
  const anchored = pageBottom - footerText - 50

  // The amount and the amount in words, side by side in one filled panel. The
  // amount cell grows with the figure, and the figure shrinks past a limit.
  const amountText = `Rp ${moneyDot(receipt.amount)}`
  let amountSize = 19
  font(doc, amountSize, 'bold')
  const amountWidth = Math.min(250, Math.max(184, doc.getTextWidth(amountText) + 30))
  while (doc.getTextWidth(amountText) > amountWidth - 30 && amountSize > 12) {
    amountSize -= 1
    font(doc, amountSize, 'bold')
  }
  const wordsX = rLeft + amountWidth + 14
  const wordsWidth = rRight - 14 - wordsX
  font(doc, 9.5, 'italic')
  const words = wrap(doc, d.receiptWords(receipt), wordsWidth).slice(0, 3)
  const panelH = Math.max(60, 32 + (words.length - 1) * 12.5 + 16)
  const free = anchored - 12 - fieldsEnd - panelH
  const panelTop = fieldsEnd + Math.max(12, free / 2)
  fill(doc, headFill)
  stroke(doc, gridLine)
  doc.setLineWidth(0.5)
  doc.rect(rLeft, panelTop, rRight - rLeft, panelH, 'FD')
  doc.line(rLeft + amountWidth, panelTop, rLeft + amountWidth, panelTop + panelH)
  font(doc, 7.5, 'normal', muted)
  doc.text(d.amount, rLeft + 14, panelTop + 18)
  doc.text(d.inWords, wordsX, panelTop + 18)
  font(doc, amountSize, 'bold')
  doc.text(amountText, rLeft + 14, panelTop + 18 + 23)
  font(doc, 9.5, 'italic')
  doc.text(words, wordsX, panelTop + 32, { lineHeightFactor: 1.32 })

  // The bank account on the left and the signature on the right.
  const footerTop = Math.max(anchored, panelTop + panelH + 18)
  const signH = Math.min(50, Math.max(32, pageBottom - footerTop - footerText))
  const rows = bankRows(brand, {
    bank: t.bank,
    branch: t.branch,
    number: t.accountNumber,
    name: t.accountName,
  })
  if (rows.length > 0) {
    let bankY = footerTop
    font(doc, 8, 'bold')
    doc.text(d.receiptBank, rLeft, bankY)
    bankY += 3
    for (const [label, value] of rows) {
      bankY += 11.5
      font(doc, 8, 'normal', muted)
      doc.text(label, rLeft, bankY)
      font(doc, 8, label === t.accountNumber ? 'bold' : 'normal')
      doc.text(value, rLeft + 70, bankY)
    }
  }

  const signX = rRight - 84
  let signY = footerTop
  font(doc, 8.5)
  doc.text([brand.documentCity, t.date(receipt.date)].filter(Boolean).join(', '), signX, signY, {
    align: 'center',
  })
  signY += 12
  doc.text(t.regards, signX, signY, { align: 'center' })
  drawSignature(doc, brand, signX, signY + 4, { w: 76, h: signH })
  signY += 4 + signH + 6
  stroke(doc, gridLine)
  doc.setLineWidth(0.5)
  doc.line(signX - 62, signY, signX + 62, signY)
  signY += 11
  if (brand.signerName) {
    font(doc, 8.5, 'bold')
    doc.text(brand.signerName, signX, signY, { align: 'center' })
  }
  if (brand.signerTitle) {
    font(doc, 7.5, 'normal', muted)
    doc.text(brand.signerTitle, signX, signY + 11, { align: 'center' })
  }

  return toBytes(doc)
}

// ── Surat jalan ──

const deliveryColumns: Column[] = [
  { width: 26, align: 'center' },
  { width: 262, align: 'left' },
  { width: 50, align: 'right' },
  { width: 50, align: 'center' },
  { width: 144, align: 'left' },
]

export function simpleDeliveryPdf(order: DeliveryPdf, brand: Brand) {
  const { t, d, accent, doc } = start(brand, (l) => l.deliveryTitle, order.number)
  const vehicle = [order.vehicle, order.driverName && d.driver(order.driverName)]
    .filter(Boolean)
    .join(', ')
  const phone = order.recipientPhone ? ` (${order.recipientPhone})` : ''

  let y = letterhead(doc, brand, t, accent.rule)
  y = heading(
    doc,
    t,
    { text: d.deliveryTitle, color: accent.title },
    [
      [t.number, order.number],
      [t.issued, t.date(order.date)],
      [d.project, `${order.project.number} · ${order.project.name}`],
      ...(vehicle ? ([[d.vehicle, vehicle]] as [string, string][]) : []),
    ],
    {
      name: order.customer.name,
      address: order.shipTo || null,
      attention: order.recipientName ? `${order.recipientName}${phone}` : null,
    },
    y,
  )

  y = paragraph(doc, d.deliveryIntro, y + 24)
  y = gridTable(
    doc,
    d.deliveryHead,
    order.items.map((item, index) => [
      String(index + 1),
      item.description,
      qty(item.qty),
      item.unit,
      item.notes ?? '',
    ]),
    deliveryColumns,
    y + 10,
    1,
  )
  if (order.notes) y = paragraph(doc, `${t.notes}: ${order.notes}`, y + 18)
  y = paragraph(doc, d.deliveryReceived, y + 18)

  const third = width / 3
  row(
    doc,
    y,
    [
      signersBlock(
        doc,
        [
          { x: left + third / 2, heading: [d.receivedBy], name: null },
          { x: left + third * 1.5, heading: [d.deliveredBy], name: order.driverName },
          {
            x: left + third * 2.5,
            heading: [t.regards],
            name: brand.signerName,
            title: brand.signerTitle,
            signature: brand,
          },
        ],
        third - 16,
      ),
    ],
    16,
  )

  pageFooters(doc, brand, t)
  return toBytes(doc)
}

// ── BAST ──

/** Label and value rows across the page, the first value bold. */
function metaRows(doc: jsPDF, rows: [string, string][], top: number) {
  const labelWidth = 90
  let y = top
  rows.forEach(([label, value], index) => {
    font(doc, 8, 'normal', muted)
    doc.text(label, left, y)
    font(doc, 8.5, index === 0 ? 'bold' : 'normal')
    const lines = wrap(doc, value, width - labelWidth)
    doc.text(lines, left + labelWidth, y, { lineHeightFactor: 1.3 })
    y += lines.length * 11.5 + 1.5
  })
  return y - 13
}

interface Party {
  label: string
  name: string
  title: string | null
  company: string
  address: string
}

/** The two parties in boxes of the same height, side by side. */
const partiesBlock =
  (doc: jsPDF, parties: [Party, Party]): Block =>
  (top, draw) => {
    const gap = 16
    const boxWidth = (width - gap) / 2
    const inner = boxWidth - 24
    const laidOut = parties.map((party) => {
      font(doc, 9.5, 'bold')
      const name = wrap(doc, party.name, inner)
      font(doc, 8.5)
      const company = wrap(doc, party.company, inner)
      font(doc, 8)
      const address = party.address ? wrap(doc, oneLine(party.address), inner) : []
      const height =
        16 +
        15 +
        (name.length - 1) * 12 +
        (party.title ? 12 : 0) +
        company.length * 12 +
        address.length * 10.4 +
        12
      return { party, name, company, address, height }
    })
    const height = Math.max(...laidOut.map((box) => box.height))
    if (!draw) return top + height
    laidOut.forEach(({ party, name, company, address }, index) => {
      const x = left + index * (boxWidth + gap)
      stroke(doc, gridLine)
      doc.setLineWidth(0.5)
      doc.rect(x, top, boxWidth, height)
      const textX = x + 12
      let y = top + 16
      font(doc, 7.5, 'bold', muted)
      doc.text(party.label, textX, y)
      y += 15
      font(doc, 9.5, 'bold')
      doc.text(name, textX, y, { lineHeightFactor: 1.25 })
      y += (name.length - 1) * 12
      if (party.title) {
        y += 12
        font(doc, 8, 'normal', muted)
        doc.text(party.title, textX, y)
      }
      font(doc, 8.5)
      for (const line of company) {
        y += 12
        doc.text(line, textX, y)
      }
      font(doc, 8, 'normal', muted)
      for (const line of address) {
        y += 10.4
        doc.text(line, textX, y)
      }
    })
    return top + height
  }

export function simpleBastPdf(bast: BastPdf, brand: Brand) {
  const { t, d, accent, doc } = start(brand, (l) => l.bastTitle, bast.number)

  let y = letterhead(doc, brand, t, accent.rule)
  font(doc, 16, 'bold', accent.title)
  doc.text(d.bastTitle, left, y + 30)
  y = metaRows(
    doc,
    [
      [t.number, bast.number],
      [t.issued, t.date(bast.date)],
      [d.project, bast.project.name],
      [d.scope, bast.scopeOfWork],
      ...(bast.reference ? ([[d.reference, bast.reference]] as [string, string][]) : []),
    ],
    y + 52,
  )

  y = paragraph(doc, d.bastOpening(bast.date, t), y + 24)
  y = row(
    doc,
    y,
    [
      partiesBlock(doc, [
        {
          label: d.firstParty,
          name: bast.party1Name,
          title: bast.party1Title,
          company: bast.party1Company,
          address: bast.party1Address,
        },
        {
          label: d.secondParty,
          name: bast.party2Name,
          title: bast.party2Title,
          company: bast.party2Company,
          address: bast.party2Address,
        },
      ]),
    ],
    10,
  )
  y = paragraph(doc, d.bastStatement(bast), y + 22)
  if (bast.notes) y = paragraph(doc, bast.notes, y + 18)
  y = paragraph(doc, d.bastClosing, y + 18)

  const columnWidth = half - 24
  row(
    doc,
    y,
    [
      signersBlock(
        doc,
        [
          {
            x: left + half / 2,
            heading: ['', d.firstParty, d.approvedBy, bast.party1Company],
            name: bast.party1Name,
            title: bast.party1Title,
          },
          {
            x: left + half * 1.5,
            heading: [
              [bast.location, t.date(bast.date)].filter(Boolean).join(', '),
              d.secondParty,
              d.preparedBy,
              bast.party2Company,
            ],
            name: bast.party2Name,
            title: bast.party2Title,
          },
        ],
        columnWidth,
      ),
    ],
    22,
  )

  pageFooters(doc, brand, t)
  return toBytes(doc)
}

// ── Purchase order ──

const purchaseColumns: Column[] = [
  { width: 26, align: 'center' },
  { width: 168, align: 'left' },
  { width: 56, align: 'center' },
  { width: 64, align: 'right' },
  { width: 70, align: 'right' },
  { width: 70, align: 'right' },
  { width: 78, align: 'right' },
]

export function simplePurchasePdf(po: PurchasePdf, brand: Brand) {
  const { t, d, accent, doc } = start(brand, (l) => l.purchaseTitle, po.number)
  const vendor = po.vendorSnapshot

  let y = letterhead(doc, brand, t, accent.rule)
  y = heading(
    doc,
    t,
    { text: d.purchaseTitle, color: accent.title },
    [
      [t.number, po.number],
      [t.issued, t.date(po.issueDate)],
      ...(po.expectedDate ? ([[d.deliverBy, t.date(po.expectedDate)]] as [string, string][]) : []),
      ...(po.project
        ? ([[d.project, `${po.project.number} · ${po.project.name}`]] as [string, string][])
        : []),
    ],
    { name: vendor.name, address: vendor.address, attention: vendor.contactName },
    y,
  )

  y = paragraph(doc, t.salutation, y + 24)
  y = paragraph(doc, d.purchaseIntro(brand.name), y + 13)
  // Lines priced per piece leave the kg columns empty.
  y = gridTable(
    doc,
    d.purchaseHead,
    po.items.map((item, index) => {
      const perKg = item.basis === 'kg'
      const piecePrice = perKg
        ? Number(item.unitPrice) * Number(item.weightPerUnit ?? 0)
        : Number(item.unitPrice)
      return [
        String(index + 1),
        item.description,
        `${qty(item.qty)} ${item.unit}`,
        perKg ? `${qty(item.weightPerUnit ?? 0)} kg` : '',
        perKg ? moneyDot(item.unitPrice) : '',
        moneyDot(piecePrice),
        moneyDot(item.amount),
      ]
    }),
    purchaseColumns,
    y + 10,
    1,
  )
  const taxed = Number(po.tax) > 0
  y = row(doc, y, [
    totalsBlock(doc, {
      lines: taxed
        ? [
            [t.subtotal, moneyDot(po.subtotal)],
            [`${t.tax} ${percent(po.taxRate)}`, moneyDot(po.tax)],
          ]
        : [],
      final: [t.total, moneyDot(po.total)],
    }),
  ])

  y = row(doc, y, [listBlock(doc, d.purchaseTerms, listLines(po.terms))], 14)
  if (po.notes) y = paragraph(doc, `${t.notes}: ${po.notes}`, y + 16)
  y = paragraph(doc, d.purchaseClosing, y + 18)

  const columnWidth = half - 24
  row(
    doc,
    y,
    [
      signersBlock(
        doc,
        [
          {
            x: left + half / 2,
            heading: [d.approvedBy, vendor.name],
            name: vendor.contactName,
          },
          {
            x: left + half * 1.5,
            heading: [d.orderedBy, brand.name],
            name: brand.signerName,
            title: brand.signerTitle,
            signature: brand,
          },
        ],
        columnWidth,
      ),
    ],
    18,
  )

  pageFooters(doc, brand, t)
  return toBytes(doc)
}

export const simpleDocLabels = docLabels
