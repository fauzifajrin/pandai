// Kwitansi, "Klasik" template: a port of the IJT app's receipt-pdf-js.ts.
import {
  type Brand,
  bankRows,
  drawImage,
  drawSignature,
  idDate,
  moneyDot,
  newDocument,
  setFont,
  toBytes,
} from './common'

export interface ReceiptPdf {
  number: string
  date: string
  receivedFrom: string
  amount: string
  /** The amount in words. */
  terbilang: string
  purpose: string
}

const a5 = { w: 595, h: 420 }
const margin = 20

export function receiptPdf(receipt: ReceiptPdf, brand: Brand) {
  const doc = newDocument('a5', 'landscape', { italic: true })

  // Double frame
  doc.setLineWidth(1.5)
  doc.rect(margin, margin, a5.w - margin * 2, a5.h - margin * 2)
  doc.setLineWidth(0.5)
  doc.rect(margin + 3, margin + 3, a5.w - margin * 2 - 6, a5.h - margin * 2 - 6)

  // Logo in a box at the top left
  const logoBoxH = 45
  const logoBoxW = 65
  const logoX = margin + 15
  const logoY = margin + 15
  doc.rect(logoX, logoY, logoBoxW, logoBoxH)
  drawImage(doc, brand.logo, { x: logoX + 5, y: logoY + 5, w: logoBoxW - 10, h: logoBoxH - 10 })

  setFont(doc, 24, 'bolditalic')
  doc.text('K W I T A N S I', logoX + logoBoxW + 40, logoY + 32)

  let y = logoY + logoBoxH + 25
  const labelX = margin + 20
  const colonX = margin + 140
  const valueX = margin + 150
  const valueWidth = a5.w - valueX - margin - 20
  const lineSpacing = 18

  const label = (text: string) => {
    setFont(doc, 10, 'italic')
    doc.text(text, labelX, y)
    doc.text(':', colonX, y)
  }

  label('Nomor')
  setFont(doc, 10, 'bold')
  doc.text(receipt.number, valueX, y)

  y += lineSpacing
  label('Sudah terima dari')
  setFont(doc, 10, 'bold')
  const from = doc.splitTextToSize(receipt.receivedFrom, valueWidth)
  doc.text(from, valueX, y)
  y += (from.length - 1) * 12

  // Long amounts wrap instead of running off the frame.
  y += lineSpacing
  label('Banyaknya uang')
  setFont(doc, 10, 'bolditalic')
  const words = doc.splitTextToSize(receipt.terbilang, valueWidth)
  doc.text(words, valueX, y)
  y += (words.length - 1) * 12

  y += lineSpacing
  label('Untuk pembayaran')
  setFont(doc, 10)
  doc.text(doc.splitTextToSize(receipt.purpose, valueWidth).slice(0, 4), valueX, y)

  // Amount box
  const boxX = margin + 20
  const boxY = a5.h - margin - 125
  doc.setLineWidth(1)
  doc.setFillColor(245, 245, 245)
  doc.rect(boxX, boxY, 180, 40, 'F')
  doc.rect(boxX, boxY, 180, 40, 'S')
  setFont(doc, 16, 'bold')
  const amount = `Rp ${moneyDot(receipt.amount)}`
  doc.text(amount, boxX + (180 - doc.getTextWidth(amount)) / 2, boxY + 26)

  const rows = bankRows(brand, { bank: 'Bank', branch: 'Cabang', number: 'Acc. No.', name: 'A/N' })
  if (rows.length > 0) {
    let bankY = boxY + 55
    setFont(doc, 8, 'bold')
    doc.text('Pembayaran dapat ditransfer ke rekening :', boxX, bankY)
    setFont(doc, 8)
    for (const [text, value] of rows) {
      bankY += 12
      doc.text(text, boxX, bankY)
      doc.text(':', boxX + 40, bankY)
      doc.text(value, boxX + 50, bankY)
    }
  }

  // Place, date and signature
  const signX = a5.w - margin - 120
  const signY = boxY + 10
  setFont(doc, 10)
  const place = brand.documentCity ? `${brand.documentCity}, ` : ''
  doc.text(`${place}${idDate(receipt.date)}`, signX, signY, { align: 'center' })
  drawSignature(doc, brand, signX, signY + 5, { w: 90, h: 60 })

  setFont(doc, 10, 'bold')
  if (brand.signerName)
    doc.text(brand.signerName.toUpperCase(), signX, signY + 75, { align: 'center' })
  const half = Math.max(40, doc.getTextWidth(brand.signerName.toUpperCase()) / 2)
  doc.line(signX - half, signY + 78, signX + half, signY + 78)
  setFont(doc, 9)
  if (brand.signerTitle) doc.text(brand.signerTitle, signX, signY + 88, { align: 'center' })

  return toBytes(doc)
}
