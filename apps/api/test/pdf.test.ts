import { describe, expect, it } from 'vitest'
import { listLines } from '../src/pdf/common'
import { type QuotePdf, quoteTerms, totalRows } from '../src/pdf/quote'

const totals = {
  taxMode: 'ppn_dpp_nilai_lain' as const,
  taxRate: '12.00',
  subtotal: '24000000.00',
  discount: '0.00',
  taxBase: '22000000.00',
  tax: '2640000.00',
  total: '26640000.00',
}

const quote = (terms: string | null, paymentTerms: string | null = null): QuotePdf => ({
  ...totals,
  number: 'Q/1',
  issueDate: '2026-12-08',
  validUntil: '2026-12-22',
  subject: 'Kanopi',
  attention: null,
  customer: { name: 'PT A', address: null },
  paymentTerms,
  terms,
  items: [],
})

describe('Klasik PDF templates', () => {
  it('drops the numbering people type in front of each term', () => {
    expect(listLines('1. DP 30%\n2) Garansi 6 bulan\n- Harga franco\n\n')).toEqual([
      'DP 30%',
      'Garansi 6 bulan',
      'Harga franco',
    ])
  })

  it('prints the validity once: from the quote, unless the terms already state it', () => {
    expect(quoteTerms(quote('DP 50%', 'Termin 2x'))).toEqual([
      'Penawaran berlaku sampai 22 Desember 2026',
      'Pembayaran: Termin 2x',
      'DP 50%',
    ])
    expect(quoteTerms(quote('1. Penawaran berlaku 30 hari\n2. DP 50%'))).toEqual([
      'Penawaran berlaku 30 hari',
      'DP 50%',
    ])
  })

  it('shows DPP nilai lain and a discount as their own total rows', () => {
    expect(totalRows(totals)).toEqual([
      ['Total', '24,000,000'],
      ['DPP Nilai Lain', '22,000,000'],
      ['PPN 12%', '2,640,000'],
      ['Grand Total', '26,640,000'],
    ])
    expect(
      totalRows({ ...totals, taxMode: 'none', discount: '500000.00', subtotal: '23500000.00' }),
    ).toEqual([
      ['Jumlah', '24,000,000'],
      ['Diskon', '-500,000'],
      ['Total', '23,500,000'],
    ])
  })
})
