// Made-up documents for the template preview in Pengaturan → Dokumen: the tenant's
// own letterhead, numbering and terms around a few typical fabrication items.
import { type DocumentLanguage, formatDocumentNumber } from '@fabrikasi/core'
import type { InvoicePdf } from './invoice'
import type { PdfLine, PdfTotals, QuotePdf } from './quote'

const items: PdfLine[] = [
  {
    description: 'Railing tangga stainless SUS 304',
    details: 'Pipa 1,5" tebal 1,2 mm, tiang setiap 1 m\nFinishing hairline',
    qty: '12',
    unit: "m'",
    unitPrice: '1250000',
    discount: null,
    amount: '15000000',
  },
  {
    description: 'Kanopi rangka baja + atap spandek',
    details: 'Rangka hollow 40x40, cat dasar dan cat akhir',
    qty: '24',
    unit: 'm²',
    unitPrice: '650000',
    discount: null,
    amount: '15600000',
  },
  {
    description: 'Pintu pagar geser besi hollow',
    details: null,
    qty: '1',
    unit: 'unit',
    unitPrice: '8500000',
    discount: null,
    amount: '8500000',
  },
  {
    description: 'Pengiriman dan pemasangan',
    details: null,
    qty: '1',
    unit: 'ls',
    unitPrice: '2000000',
    discount: null,
    amount: '2000000',
  },
]

const totals: PdfTotals = {
  taxMode: 'ppn',
  taxRate: '11',
  subtotal: '41100000',
  discount: '0',
  taxBase: '41100000',
  tax: '4521000',
  total: '45621000',
}

const customer = {
  name: 'PT Contoh Pelanggan',
  address: 'Jl. Industri Raya No. 10, Kawasan Industri Jababeka, Bekasi 17530',
}

const wording = {
  en: { subject: 'Railing, canopy and gate works', payment: 'DP 50%, balance after handover' },
  id: {
    subject: 'Pekerjaan railing, kanopi dan pagar',
    payment: 'DP 50%, pelunasan setelah serah terima',
  },
}

interface SampleSettings {
  documentCode: string
  quoteNumberFormat: string
  quoteValidityDays: number
  quoteTerms: string
  invoiceNumberFormat: string
  invoiceDueDays: number
}

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export function sampleQuote(
  settings: SampleSettings,
  today: string,
  language: DocumentLanguage,
): QuotePdf {
  return {
    ...totals,
    number: formatDocumentNumber(settings.quoteNumberFormat, {
      seq: 1,
      date: today,
      code: settings.documentCode,
    }),
    issueDate: today,
    validUntil: addDays(today, settings.quoteValidityDays),
    subject: wording[language].subject,
    attention: 'Bp. Budi (Purchasing)',
    customer,
    paymentTerms: wording[language].payment,
    terms: settings.quoteTerms,
    items,
  }
}

export function sampleInvoice(
  settings: SampleSettings,
  today: string,
): InvoicePdf & { dueDate: string } {
  return {
    ...totals,
    number: formatDocumentNumber(settings.invoiceNumberFormat, {
      seq: 1,
      date: today,
      code: settings.documentCode,
    }),
    issueDate: today,
    dueDate: addDays(today, settings.invoiceDueDays),
    attention: 'Bp. Budi (Purchasing)',
    customer,
    notes: null,
    retentionPercent: null,
    retention: '0',
    amountDue: totals.total,
    items,
  }
}
