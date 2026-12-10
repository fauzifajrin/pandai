// Made-up documents for the template preview in Pengaturan → Dokumen: the tenant's
// own letterhead, numbering and terms around a few typical fabrication items.
import { type DocumentLanguage, formatDocumentNumber, terbilang } from '@fabrikasi/core'
import type { BastPdf } from './bast'
import type { Brand } from './common'
import type { DeliveryPdf } from './delivery'
import type { InvoicePdf } from './invoice'
import type { PurchasePdf } from './purchase'
import type { PdfLine, PdfTotals, QuotePdf } from './quote'
import type { ReceiptPdf } from './receipt'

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
  en: {
    subject: 'Railing, canopy and gate works',
    payment: 'DP 50%, balance after handover',
    downPayment: 'Down payment 50%, railing, canopy and gate works',
    scope: 'stair railing, steel canopy and sliding gate',
    purchaseTerms: 'Payment 30 days after the goods are received\nDeliver to our workshop',
  },
  id: {
    subject: 'Pekerjaan railing, kanopi dan pagar',
    payment: 'DP 50%, pelunasan setelah serah terima',
    downPayment: 'DP 50% pekerjaan railing, kanopi dan pagar',
    scope: 'railing tangga, kanopi baja dan pintu pagar geser',
    purchaseTerms: 'Pembayaran 30 hari setelah barang diterima\nBarang dikirim ke workshop kami',
  },
}

interface SampleSettings {
  documentCode: string
  quoteNumberFormat: string
  quoteValidityDays: number
  quoteTerms: string
  projectNumberFormat: string
  invoiceNumberFormat: string
  invoiceDueDays: number
  receiptNumberFormat: string
  deliveryNumberFormat: string
  bastNumberFormat: string
  purchaseNumberFormat: string
  purchaseTerms: string
}

const number = (format: string, settings: SampleSettings, today: string) =>
  formatDocumentNumber(format, { seq: 1, date: today, code: settings.documentCode })

const project = (settings: SampleSettings, today: string, language: DocumentLanguage) => ({
  number: number(settings.projectNumberFormat, settings, today),
  name: `${wording[language].subject} PT Contoh Pelanggan`,
})

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export function sampleQuote(
  settings: SampleSettings,
  today: string,
  language: DocumentLanguage,
): QuotePdf {
  return {
    ...totals,
    number: number(settings.quoteNumberFormat, settings, today),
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
    number: number(settings.invoiceNumberFormat, settings, today),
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

export function sampleReceipt(
  settings: SampleSettings,
  today: string,
  language: DocumentLanguage,
): ReceiptPdf {
  const amount = '22810500'
  return {
    number: number(settings.receiptNumberFormat, settings, today),
    date: today,
    receivedFrom: customer.name,
    amount,
    terbilang: terbilang(amount),
    purpose: `${wording[language].downPayment} (Invoice ${number(settings.invoiceNumberFormat, settings, today)})`,
  }
}

export function sampleDelivery(
  settings: SampleSettings,
  today: string,
  language: DocumentLanguage,
): DeliveryPdf {
  return {
    number: number(settings.deliveryNumberFormat, settings, today),
    date: today,
    customer,
    project: project(settings, today, language),
    shipTo: customer.address,
    recipientName: 'Bp. Budi',
    recipientPhone: '0812-3456-7890',
    vehicle: 'Pick up B 1234 XYZ',
    driverName: 'Asep',
    notes: null,
    items: items.slice(0, 3).map((item) => ({
      description: item.description,
      qty: item.qty,
      unit: item.unit,
      notes: item.details?.split('\n')[0] ?? null,
    })),
  }
}

export function sampleBast(
  settings: SampleSettings,
  today: string,
  language: DocumentLanguage,
  brand: Brand,
): BastPdf {
  return {
    number: number(settings.bastNumberFormat, settings, today),
    date: today,
    project: { name: project(settings, today, language).name },
    scopeOfWork: wording[language].scope,
    reference: 'PO/CP/2026/017',
    progress: 100,
    location: brand.documentCity || 'Bekasi',
    notes: null,
    party1Name: 'Budi Santoso',
    party1Title: 'Project Manager',
    party1Company: customer.name,
    party1Address: customer.address,
    party2Name: brand.signerName || 'Nama penanda tangan',
    party2Title: brand.signerTitle || null,
    party2Company: brand.name,
    party2Address: brand.address,
  }
}

export function samplePurchase(
  settings: SampleSettings,
  today: string,
  language: DocumentLanguage,
): PurchasePdf {
  return {
    number: number(settings.purchaseNumberFormat, settings, today),
    issueDate: today,
    expectedDate: addDays(today, 7),
    vendorSnapshot: {
      name: 'CV Contoh Baja',
      address: 'Jl. Raya Narogong Km 12, Bekasi',
      contactName: 'Bp. Hendra',
    },
    project: project(settings, today, language),
    taxRate: '11',
    subtotal: '20272000',
    tax: '2229920',
    total: '22501920',
    terms: settings.purchaseTerms || wording[language].purchaseTerms,
    notes: null,
    items: [
      {
        description: 'Besi hollow 40x40 tebal 1,6 mm',
        basis: 'kg',
        qty: '40',
        unit: 'btg',
        weightPerUnit: '9.2',
        unitPrice: '16500',
        amount: '6072000',
      },
      {
        description: 'Pipa stainless SUS 304 1,5" tebal 1,2 mm',
        basis: 'unit',
        qty: '20',
        unit: 'btg',
        weightPerUnit: null,
        unitPrice: '425000',
        amount: '8500000',
      },
      {
        description: 'Atap spandek 0,35 mm',
        basis: 'unit',
        qty: '60',
        unit: 'lbr',
        weightPerUnit: null,
        unitPrice: '95000',
        amount: '5700000',
      },
    ],
  }
}
