import { describe, expect, it } from 'vitest'
import { addDays, defaultDocumentCode, formatDocumentNumber, quoteNumber } from '../src/numbering'

describe('numbering', () => {
  const format = '{####}/QUOTE/{KODE}/{ROMAN}/{YYYY}'

  it('renders the IJT quote format', () => {
    expect(formatDocumentNumber(format, { seq: 12, date: '2026-12-07', code: 'LPF' })).toBe(
      '0012/QUOTE/LPF/XII/2026',
    )
  })

  it('grows past the padding width', () => {
    expect(formatDocumentNumber(format, { seq: 10000, date: '2026-03-01', code: 'IJT' })).toBe(
      '10000/QUOTE/IJT/III/2026',
    )
  })

  it('supports month and short-year tokens', () => {
    expect(
      formatDocumentNumber('INV/{YY}{MM}/{###}', { seq: 7, date: '2027-01-15', code: 'X' }),
    ).toBe('INV/2701/007')
  })

  it('names revisions', () => {
    expect(quoteNumber('0012/QUOTE/LPF/XII/2026', 0)).toBe('0012/QUOTE/LPF/XII/2026')
    expect(quoteNumber('0012/QUOTE/LPF/XII/2026', 2)).toBe('0012/QUOTE/LPF/XII/2026 Rev.2')
  })

  it('derives a company code from the name', () => {
    expect(defaultDocumentCode('CV Logam Prima Fabrikasi')).toBe('LPF')
    expect(defaultDocumentCode('PT. Ilham Jaya Teknik')).toBe('IJT')
    expect(defaultDocumentCode('CV')).toBe('DOC')
  })

  it('adds days across months and years', () => {
    expect(addDays('2026-12-25', 14)).toBe('2027-01-08')
  })
})
