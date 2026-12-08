// BAST, "Klasik" template: a port of the IJT app's bast-pdf.ts, with its own
// compact letterhead.
import { bastOpening, bastStatement } from '@fabrikasi/core'
import { type Brand, drawImage, idDate, letter, newDocument, setFont, toBytes } from './common'

export interface BastPdf {
  number: string
  date: string
  project: { name: string }
  scopeOfWork: string
  reference: string | null
  progress: number
  location: string
  notes: string | null
  party1Name: string
  party1Title: string | null
  party1Company: string
  party1Address: string
  party2Name: string
  party2Title: string | null
  party2Company: string
  party2Address: string
}

export function bastPdf(bast: BastPdf, brand: Brand) {
  const doc = newDocument('letter', 'portrait')
  const marginX = 72
  const contentW = letter.width - marginX * 2
  const bottom = letter.height - 50
  let y = marginX

  // Letterhead
  drawImage(doc, brand.logo, { x: marginX, y: y - 15, w: 71, h: 50 })
  // Shifted right so the text clears the logo.
  const textCenterX = letter.width / 2 + 35
  const textWidth = 2 * Math.min(textCenterX - (marginX + 81), letter.width - marginX - textCenterX)

  setFont(doc, 18, 'bold')
  doc.text(brand.name, textCenterX, y, { align: 'center' })
  setFont(doc, 9)
  let addrY = y + 14
  for (const part of brand.address.split(/\r?\n/).filter(Boolean)) {
    for (const line of doc.splitTextToSize(part, textWidth) as string[]) {
      doc.text(line, textCenterX, addrY, { align: 'center' })
      addrY += 12
    }
  }
  const contact = [
    brand.email && `E-mail : ${brand.email}`,
    brand.contact && `Cp : ${brand.contact}`,
  ].filter(Boolean)
  if (contact.length > 0) {
    doc.setTextColor(0, 0, 255)
    doc.text(contact.join('     '), textCenterX, addrY, { align: 'center' })
    doc.setTextColor(0, 0, 0)
  }
  y = Math.max(addrY + 20, y + 45)

  doc.setDrawColor(0)
  doc.setLineWidth(1)
  doc.line(marginX, y, letter.width - marginX, y)
  y += 30

  // Title
  const title = 'BERITA ACARA SERAH TERIMA'
  setFont(doc, 14, 'bold')
  doc.text(title, letter.width / 2, y, { align: 'center' })
  const titleWidth = doc.getTextWidth(title)
  doc.setLineWidth(1.5)
  doc.line(letter.width / 2 - titleWidth / 2, y + 2, letter.width / 2 + titleWidth / 2, y + 2)
  y += 35

  // Project details
  setFont(doc, 10)
  const colonX = marginX + 100
  const valueX = colonX + doc.getTextWidth(':  ')
  const meta = (label: string, value: string) => {
    doc.text(label, marginX, y)
    const [first = '', ...rest] = doc.splitTextToSize(
      value,
      letter.width - marginX - valueX,
    ) as string[]
    doc.text(`:  ${first}`, colonX, y)
    for (const line of rest) {
      y += 14
      doc.text(line, valueX, y)
    }
    y += 14
  }
  meta('Project', bast.project.name)
  meta('Scope Of Work', bast.scopeOfWork)
  meta('Subcontractor', bast.party2Company)
  meta('Our Reff. No.', bast.reference || bast.number)
  y += 10

  doc.text(bastOpening(bast.date), marginX, y)
  y += 14
  doc.text('kami yang bertanda tangan di bawah ini :', marginX, y)
  y += 20

  const indent1 = marginX + 20
  const indent2 = indent1 + 60
  const indent3 = indent2 + 10
  const party = (title: string, name: string, address: string, role: string, company: string) => {
    doc.text(title, indent1, y)
    doc.text(':', indent2, y)
    doc.text(name, indent3, y)
    y += 14
    doc.text('Alamat', indent1 + 12, y)
    doc.text(':', indent2, y)
    const addressLines = doc.splitTextToSize(address, letter.width - indent3 - marginX)
    doc.text(addressLines, indent3, y)
    y += addressLines.length * 14 + 6
    const roleLines = doc.splitTextToSize(
      `Selaku wakil dari ${company} dalam hal ini disebut ${role}`,
      letter.width - indent1 - 12 - marginX,
    )
    doc.text(roleLines, indent1 + 12, y)
    y += roleLines.length * 14 + 14
  }
  party('1. Nama', bast.party1Name, bast.party1Address, 'PIHAK PERTAMA', bast.party1Company)
  party('2. Nama', bast.party2Name, bast.party2Address, 'PIHAK KEDUA', bast.party2Company)

  const statement = doc.splitTextToSize(bastStatement(bast), contentW)
  doc.text(statement, marginX, y, { align: 'justify', maxWidth: contentW })
  y += statement.length * 14 + 20

  if (bast.notes) {
    const notes = doc.splitTextToSize(bast.notes, contentW)
    if (y + notes.length * 14 > bottom) {
      doc.addPage('letter', 'portrait')
      y = marginX
    }
    doc.text(notes, marginX, y)
    y += notes.length * 14 + 20
  }

  doc.text(
    'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',
    marginX,
    y,
  )
  y += 40

  // Signatures
  const company1 = doc.splitTextToSize(bast.party1Company, 150) as string[]
  const company2 = doc.splitTextToSize(bast.party2Company, 150) as string[]
  // The signature block is about 150pt tall and may run closer to the edge than text.
  if (y + 136 + Math.max(company1.length, company2.length) * 14 > letter.height - 25) {
    doc.addPage('letter', 'portrait')
    y = marginX
  }
  const leftX = letter.width * 0.3
  const rightX = letter.width * 0.75
  doc.text(`${bast.location},`, rightX, y, { align: 'center' })
  y += 14
  doc.text(idDate(bast.date), rightX, y, { align: 'center' })
  y += 30

  doc.text('PIHAK PERTAMA', leftX, y, { align: 'center' })
  doc.text('PIHAK KEDUA', rightX, y, { align: 'center' })
  y += 14
  doc.text('Disetujui Oleh,', leftX, y, { align: 'center' })
  doc.text('Dibuat oleh,', rightX, y, { align: 'center' })
  y += 14
  doc.text(company1, leftX, y, { align: 'center' })
  doc.text(company2, rightX, y, { align: 'center' })
  y += Math.max(company1.length, company2.length) * 14 + 50

  setFont(doc, 10, 'bold')
  doc.setLineWidth(1)
  for (const [x, name] of [
    [leftX, bast.party1Name],
    [rightX, bast.party2Name],
  ] as const) {
    const text = `( ${name} )`
    doc.text(text, x, y, { align: 'center' })
    const width = doc.getTextWidth(text)
    doc.line(x - width / 2, y + 2, x + width / 2, y + 2)
  }
  setFont(doc, 10)
  if (bast.party1Title) doc.text(bast.party1Title, leftX, y + 14, { align: 'center' })
  if (bast.party2Title) doc.text(bast.party2Title, rightX, y + 14, { align: 'center' })

  return toBytes(doc)
}
