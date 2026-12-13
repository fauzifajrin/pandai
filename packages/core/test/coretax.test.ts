import { describe, expect, it } from 'vitest'
import {
  buyerIssues,
  type CoretaxBuyer,
  type CoretaxInvoice,
  type CoretaxSeller,
  coretaxVat,
  coretaxXml,
  currentTaxMonth,
  formatTaxMonth,
  normalizeNitku,
  normalizeTin,
  sellerIssues,
  trxCode,
  unitCode,
  uploadDeadline,
} from '../src/coretax'
import { calculateTotals, lineAmount } from '../src/money'

const seller: CoretaxSeller = { npwp: '01.234.567.8-901.000', nitku: '', itemKind: 'goods' }
const buyer: CoretaxBuyer = {
  name: 'PT Air & Bersih',
  address: 'Jl. Industri 8,\nKarawang',
  email: 'pajak@air.test',
  taxIdKind: 'npwp',
  taxId: '0987654321098000',
  nitku: null,
  vatCollector: null,
}
const invoice: CoretaxInvoice = {
  number: 'INV/2026/11/0007',
  date: '2026-11-20',
  taxMode: 'ppn_dpp_nilai_lain',
  taxRate: '12.00',
  buyer,
  lines: [
    {
      description: 'Railing  tangga\nSS304',
      qty: '12.500',
      unit: "m'",
      unitPrice: '850000.00',
      discount: '125000.00',
      amount: '10500000.00',
    },
    {
      description: 'Catatan',
      qty: '1.000',
      unit: 'ls',
      unitPrice: '0.00',
      discount: '0',
      amount: '0.00',
    },
  ],
}

describe('coretax', () => {
  it('turns NPWP and NITKU into the digits Coretax wants', () => {
    expect(normalizeTin('01.234.567.8-901.000')).toBe('0012345678901000')
    expect(normalizeTin('0987654321098000')).toBe('0987654321098000')
    expect(normalizeTin('12345')).toBeNull()
    expect(normalizeNitku('0012345678901000', '')).toBe('0012345678901000000000')
    expect(normalizeNitku('0012345678901000', '000001')).toBe('0012345678901000000001')
    expect(normalizeNitku('0012345678901000', '0012345678901000000002')).toBe(
      '0012345678901000000002',
    )
    // Another company's NITKU is not this one's branch.
    expect(normalizeNitku('0012345678901000', '9999999999999999000002')).toBeNull()
  })

  it('maps the units shops type to Coretax units', () => {
    expect(unitCode('Kg')).toBe('UM.0003')
    expect(unitCode("m'")).toBe('UM.0013')
    expect(unitCode('M2')).toBe('UM.0012')
    expect(unitCode('pcs.')).toBe('UM.0021')
    expect(unitCode('Lbr')).toBe('UM.0020')
    expect(unitCode('unit')).toBe('UM.0018')
    expect(unitCode('btg')).toBe('UM.0033')
    expect(unitCode('LS')).toBe('UM.0033')
  })

  it('picks the kode transaksi from the tax mode and the buyer', () => {
    expect(trxCode('ppn_dpp_nilai_lain', null)).toBe('04')
    expect(trxCode('ppn', null)).toBe('01')
    expect(trxCode('ppn_dpp_nilai_lain', 'treasurer')).toBe('02')
    expect(trxCode('ppn_dpp_nilai_lain', 'other')).toBe('03')
  })

  it('says what is missing before a faktur can be made', () => {
    expect(sellerIssues(seller)).toEqual([])
    expect(sellerIssues({ ...seller, npwp: '' })[0]).toMatch(/NPWP perusahaan/)
    expect(sellerIssues({ ...seller, nitku: '123' })[0]).toMatch(/NITKU/)
    expect(buyerIssues(buyer)).toEqual([])
    expect(buyerIssues({ ...buyer, taxId: null, address: '' })).toEqual([
      'NPWP pelanggan belum diisi atau tidak 15/16 digit',
      'Alamat pelanggan belum diisi',
    ])
    expect(buyerIssues({ ...buyer, taxIdKind: 'nik', taxId: '3201' })).toEqual([
      'NIK pelanggan harus 16 digit',
    ])
  })

  it('writes the TaxInvoiceBulk file with DPP nilai lain per line', () => {
    const xml = coretaxXml(seller, [invoice])
    expect(xml).toContain('<TIN>0012345678901000</TIN>')
    expect(xml).toContain('<TrxCode>04</TrxCode>')
    expect(xml).toContain('<RefDesc>INV/2026/11/0007</RefDesc>')
    expect(xml).toContain('<SellerIDTKU>0012345678901000000000</SellerIDTKU>')
    expect(xml).toContain('<BuyerTin>0987654321098000</BuyerTin>')
    expect(xml).toContain('<BuyerDocument>TIN</BuyerDocument>')
    expect(xml).toContain('<BuyerDocumentNumber/>')
    expect(xml).toContain('<BuyerName>PT Air &amp; Bersih</BuyerName>')
    expect(xml).toContain('<BuyerAdress>Jl. Industri 8, Karawang</BuyerAdress>')
    expect(xml).toContain('<BuyerIDTKU>0987654321098000000000</BuyerIDTKU>')
    // The zero-amount note line is left out.
    expect(xml.match(/<GoodService>/g)).toHaveLength(1)
    const line = xml.slice(xml.indexOf('<GoodService>'), xml.indexOf('</GoodService>'))
    for (const part of [
      '<Opt>A</Opt>',
      '<Code>000000</Code>',
      '<Name>Railing tangga SS304</Name>',
      '<Unit>UM.0013</Unit>',
      '<Price>850000.00</Price>',
      '<Qty>12.5</Qty>',
      '<TotalDiscount>125000.00</TotalDiscount>',
      '<TaxBase>10500000.00</TaxBase>',
      '<OtherTaxBase>9625000.00</OtherTaxBase>',
      '<VATRate>12</VATRate>',
      '<VAT>1155000.00</VAT>',
      '<STLGRate>0</STLGRate>',
      '<STLG>0.00</STLG>',
    ]) {
      expect(line).toContain(part)
    }
    // Element order matters to the XSD.
    const order = ['TaxInvoiceDate', 'TaxInvoiceOpt', 'TrxCode', 'AddInfo', 'CustomDoc']
    const at = order.map((name) => xml.indexOf(`<${name}`))
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(coretaxVat(invoice, seller)).toBe('1155000.00')
  })

  it('uses the full price for kode 01 and fills the document for buyers without NPWP', () => {
    const xml = coretaxXml({ ...seller, itemKind: 'services' }, [
      {
        ...invoice,
        taxMode: 'ppn',
        buyer: { ...buyer, taxIdKind: 'nik', taxId: '3201-0101-0101-0001' },
      },
    ])
    expect(xml).toContain('<TrxCode>01</TrxCode>')
    expect(xml).toContain('<Opt>B</Opt>')
    expect(xml).toContain('<OtherTaxBase>10500000.00</OtherTaxBase>')
    expect(xml).toContain('<VAT>1260000.00</VAT>')
    expect(xml).toContain('<BuyerTin>0000000000000000</BuyerTin>')
    expect(xml).toContain('<BuyerDocument>National ID</BuyerDocument>')
    expect(xml).toContain('<BuyerDocumentNumber>3201010101010001</BuyerDocumentNumber>')
    expect(xml).toContain('<BuyerIDTKU>000000</BuyerIDTKU>')
  })

  it('keeps the full price as DPP for a VAT collector when the invoice charged PPN on it', () => {
    const lines = [{ qty: '1', unitPrice: '100000000', discount: '0' }]
    const totals = calculateTotals(lines, { mode: 'ppn', rate: 12 })
    const ppnInvoice: CoretaxInvoice = {
      ...invoice,
      taxMode: 'ppn',
      taxBase: totals.taxBase,
      tax: totals.tax,
      buyer: { ...buyer, vatCollector: 'treasurer' },
      lines: lines.map((l) => ({ ...l, description: 'Rangka', unit: 'ls', amount: lineAmount(l) })),
    }
    const xml = coretaxXml(seller, [ppnInvoice])
    expect(xml).toContain('<TrxCode>02</TrxCode>')
    expect(xml).toContain('<OtherTaxBase>100000000.00</OtherTaxBase>')
    expect(coretaxVat(ppnInvoice, seller)).toBe(totals.tax)
    expect(totals.tax).toBe('12000000.00')
    // DPP nilai lain with a collector still uses 11/12.
    const dpp = calculateTotals(lines, { mode: 'ppn_dpp_nilai_lain', rate: 12 })
    expect(
      coretaxVat(
        { ...ppnInvoice, taxMode: 'ppn_dpp_nilai_lain', taxBase: dpp.taxBase, tax: dpp.tax },
        seller,
      ),
    ).toBe('11000000.00')
  })

  it('makes the faktur lines add up to the invoice DPP and PPN exactly', () => {
    const lines = [
      { qty: '1', unitPrice: '1000001', discount: '0' },
      { qty: '3', unitPrice: '333333.33', discount: '0' },
      { qty: '7', unitPrice: '14285.71', discount: '1.5' },
    ]
    for (const mode of ['ppn', 'ppn_dpp_nilai_lain'] as const) {
      const totals = calculateTotals(lines, { mode, rate: 12 })
      const inv: CoretaxInvoice = {
        ...invoice,
        taxMode: mode,
        taxBase: totals.taxBase,
        tax: totals.tax,
        lines: lines.map((l) => ({ ...l, description: 'x', unit: 'ls', amount: lineAmount(l) })),
      }
      expect(coretaxVat(inv, seller)).toBe(totals.tax)
      const xml = coretaxXml(seller, [inv])
      const sumOf = (tag: string) =>
        [...xml.matchAll(new RegExp(`<${tag}>([\\d.]+)</${tag}>`, 'g'))]
          .reduce((s, m) => s + Math.round(Number(m[1]) * 100), 0)
          .toString()
      expect(sumOf('OtherTaxBase')).toBe(String(Math.round(Number(totals.taxBase) * 100)))
      expect(sumOf('VAT')).toBe(String(Math.round(Number(totals.tax) * 100)))
    }
  })

  it('knows the masa pajak and its upload deadline', () => {
    expect(uploadDeadline('2026-11')).toBe('2026-12-20')
    expect(uploadDeadline('2026-12')).toBe('2027-01-20')
    expect(currentTaxMonth('2026-12-10')).toBe('2026-11')
    expect(currentTaxMonth('2026-12-20')).toBe('2026-11')
    expect(currentTaxMonth('2026-12-21')).toBe('2026-12')
    expect(currentTaxMonth('2027-01-05')).toBe('2026-12')
    expect(formatTaxMonth('2026-11')).toBe('November 2026')
  })
})
