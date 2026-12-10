// PDF documents, rendered on request from the stored data and the tenant's
// current company details, in the tenant's chosen template (Klasik or Simple,
// FR-PDF-5).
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
import {
  sampleBast,
  sampleDelivery,
  sampleInvoice,
  samplePurchase,
  sampleQuote,
  sampleReceipt,
} from './sample'
import { simpleInvoicePdf, simpleQuotePdf } from './simple'
import {
  simpleBastPdf,
  simpleDeliveryPdf,
  simplePurchasePdf,
  simpleReceiptPdf,
} from './simple-docs'

export { pdfFilename, pdfResponse } from './brand'

export interface PdfFile {
  bytes: Uint8Array<ArrayBuffer>
  /** File name without the extension. */
  name: string
}

type Brand = Awaited<ReturnType<typeof loadBrand>>

/** Picks the Simple or the Klasik drawing of a document by the tenant's template. */
const byTemplate =
  <T>(
    simple: (data: T, brand: Brand) => PdfFile['bytes'],
    klasik: (data: T, brand: Brand) => PdfFile['bytes'],
  ) =>
  (data: T, brand: Brand) =>
    brand.template === 'simple' ? simple(data, brand) : klasik(data, brand)

const renderQuote = byTemplate(simpleQuotePdf, quotePdf)
const renderInvoice = byTemplate(simpleInvoicePdf, invoicePdf)
const renderReceipt = byTemplate(simpleReceiptPdf, receiptPdf)
const renderDelivery = byTemplate(simpleDeliveryPdf, deliveryPdf)
const renderBast = byTemplate(simpleBastPdf, bastPdf)
const renderPurchase = byTemplate(simplePurchasePdf, purchasePdf)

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
  const brand = await loadBrand(tx)
  const english = brand.template === 'simple' && brand.language === 'en'
  const kind = withholdingLabel[payment.withholdingKind]
  const amount = `Rp ${moneyDot(payment.withholdingAmount)}`
  const withheld =
    payment.withholdingKind === 'none' || Number(payment.withholdingAmount) <= 0
      ? ''
      : english
        ? `, including ${kind} withheld ${amount}`
        : `, termasuk ${kind} dipotong ${amount}`
  const bytes = renderReceipt(
    {
      number: payment.receiptNumber,
      date: payment.date,
      receivedFrom: invoice.customer.name,
      // The kwitansi covers what the payment settled, withheld tax included.
      amount: payment.settled,
      terbilang: payment.terbilang,
      purpose: `${invoice.subject} (Invoice ${invoice.number})${withheld}`,
    },
    brand,
  )
  return { bytes, name: `Kwitansi ${payment.receiptNumber}` }
}

export async function deliveryFile(tx: Tx, id: string): Promise<PdfFile> {
  const order = await getDeliveryOrder(tx, id)
  const bytes = renderDelivery(order, await loadBrand(tx))
  return { bytes, name: `Surat jalan ${order.number}` }
}

export async function bastFile(tx: Tx, id: string): Promise<PdfFile> {
  const bast = await getBast(tx, id)
  const bytes = renderBast(bast, await loadBrand(tx))
  return { bytes, name: `BAST ${bast.number}` }
}

export async function purchaseFile(tx: Tx, id: string): Promise<PdfFile> {
  const po = await getPurchase(tx, id)
  const bytes = renderPurchase(po, await loadBrand(tx))
  return { bytes, name: `PO ${po.number}` }
}

const previewNames = {
  quote: 'Contoh penawaran',
  invoice: 'Contoh invoice',
  receipt: 'Contoh kwitansi',
  delivery: 'Contoh surat jalan',
  bast: 'Contoh BAST',
  purchase: 'Contoh PO',
} satisfies Record<DocumentPreviewQuery['doc'], string>

/**
 * A sample document with the tenant's letterhead in the template, colour and
 * language being chosen, so it can be seen before it's saved.
 */
export async function documentPreviewFile(
  tx: Tx,
  { doc, template, color, language }: DocumentPreviewQuery,
): Promise<PdfFile> {
  const brand = { ...(await loadBrand(tx)), template, color, language }
  const settings = await getTenantSettings(tx)
  const today = todayIn()
  const render = {
    quote: () => renderQuote(sampleQuote(settings, today, language), brand),
    invoice: () => renderInvoice(sampleInvoice(settings, today), brand),
    receipt: () => renderReceipt(sampleReceipt(settings, today, language), brand),
    delivery: () => renderDelivery(sampleDelivery(settings, today, language), brand),
    bast: () => renderBast(sampleBast(settings, today, language, brand), brand),
    purchase: () => renderPurchase(samplePurchase(settings, today, language), brand),
  }
  return { bytes: render[doc](), name: previewNames[doc] }
}
