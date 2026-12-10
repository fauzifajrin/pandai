// PDF documents, rendered on request from the stored data and the tenant's
// current company details. Quotes and invoices come in the tenant's chosen
// template (Klasik or Simple, FR-PDF-5); the other documents are Klasik.
import {
  type DocumentPreviewQuery,
  DomainError,
  getBast,
  getDeliveryOrder,
  getInvoice,
  getPublicQuote,
  getPurchase,
  getQuote,
  getTenantSettings,
  todayIn,
  withholdingLabel,
} from '@fabrikasi/core'
import type { Tx } from '@fabrikasi/db'
import { bastPdf } from './bast'
import { loadBrand } from './brand'
import { moneyDot } from './common'
import { deliveryPdf } from './delivery'
import { invoicePdf } from './invoice'
import { purchasePdf } from './purchase'
import { quotePdf } from './quote'
import { receiptPdf } from './receipt'
import { sampleInvoice, sampleQuote } from './sample'
import { simpleInvoicePdf, simpleQuotePdf } from './simple'

export { pdfFilename, pdfResponse } from './brand'

export interface PdfFile {
  bytes: Uint8Array<ArrayBuffer>
  /** File name without the extension. */
  name: string
}

type Brand = Awaited<ReturnType<typeof loadBrand>>
type QuoteData = Parameters<typeof quotePdf>[0]
type InvoiceData = Parameters<typeof simpleInvoicePdf>[0]

const renderQuote = (quote: QuoteData, brand: Brand) =>
  brand.template === 'simple' ? simpleQuotePdf(quote, brand) : quotePdf(quote, brand)

const renderInvoice = (invoice: InvoiceData, brand: Brand) =>
  brand.template === 'simple' ? simpleInvoicePdf(invoice, brand) : invoicePdf(invoice, brand)

export async function quoteFile(tx: Tx, id: string): Promise<PdfFile> {
  const quote = await getQuote(tx, id)
  const bytes = renderQuote({ ...quote, customer: quote.customerSnapshot }, await loadBrand(tx))
  return { bytes, name: `Penawaran ${quote.number}` }
}

/** The quote behind a public link, as the customer may download it. */
export async function publicQuoteFile(tx: Tx, baseNumber: string): Promise<PdfFile | null> {
  const data = await getPublicQuote(tx, baseNumber, { recordView: false })
  if (data.state !== 'ready') return null
  const bytes = renderQuote(data.quote, await loadBrand(tx))
  return { bytes, name: `Penawaran ${data.quote.number}` }
}

export async function invoiceFile(tx: Tx, id: string): Promise<PdfFile> {
  const invoice = await getInvoice(tx, id)
  const bytes = renderInvoice(invoice, await loadBrand(tx))
  return { bytes, name: `Invoice ${invoice.number}` }
}

/** The kwitansi for one payment of an invoice. */
export async function receiptFile(tx: Tx, invoiceId: string, paymentId: string): Promise<PdfFile> {
  const invoice = await getInvoice(tx, invoiceId)
  const payment = invoice.payments.find((p) => p.id === paymentId)
  if (!payment) throw new DomainError('not_found', 'Pembayaran tidak ditemukan')
  const withheld =
    payment.withholdingKind !== 'none' && Number(payment.withholdingAmount) > 0
      ? `, termasuk ${withholdingLabel[payment.withholdingKind]} dipotong Rp ${moneyDot(payment.withholdingAmount)}`
      : ''
  const bytes = receiptPdf(
    {
      number: payment.receiptNumber,
      date: payment.date,
      receivedFrom: invoice.customer.name,
      // The kwitansi covers what the payment settled, withheld tax included.
      amount: payment.settled,
      terbilang: payment.terbilang,
      purpose: `${invoice.subject} (Invoice ${invoice.number})${withheld}`,
    },
    await loadBrand(tx),
  )
  return { bytes, name: `Kwitansi ${payment.receiptNumber}` }
}

export async function deliveryFile(tx: Tx, id: string): Promise<PdfFile> {
  const order = await getDeliveryOrder(tx, id)
  const bytes = deliveryPdf(order, await loadBrand(tx))
  return { bytes, name: `Surat jalan ${order.number}` }
}

export async function bastFile(tx: Tx, id: string): Promise<PdfFile> {
  const bast = await getBast(tx, id)
  const bytes = bastPdf(bast, await loadBrand(tx))
  return { bytes, name: `BAST ${bast.number}` }
}

export async function purchaseFile(tx: Tx, id: string): Promise<PdfFile> {
  const po = await getPurchase(tx, id)
  const bytes = purchasePdf(po, await loadBrand(tx))
  return { bytes, name: `PO ${po.number}` }
}

/**
 * A sample quote or invoice with the tenant's letterhead in the template, colour
 * and language being chosen, so it can be seen before it's saved.
 */
export async function documentPreviewFile(
  tx: Tx,
  { doc, template, color, language }: DocumentPreviewQuery,
): Promise<PdfFile> {
  const brand = { ...(await loadBrand(tx)), template, color, language }
  const settings = await getTenantSettings(tx)
  const today = todayIn()
  if (doc === 'invoice') {
    return { bytes: renderInvoice(sampleInvoice(settings, today), brand), name: 'Contoh invoice' }
  }
  return {
    bytes: renderQuote(sampleQuote(settings, today, language), brand),
    name: 'Contoh penawaran',
  }
}
