import { formatRupiah } from '@fabrikasi/core/money'
import type { QuoteStatus } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const quotesQuery = (status?: QuoteStatus) =>
  queryOptions({
    queryKey: ['quotes', 'list', status ?? 'active'],
    queryFn: async () => (await ok(client.api.quotes.$get({ query: { status } }))).json(),
  })

export const quoteQuery = (id: string) =>
  queryOptions({
    queryKey: ['quotes', 'detail', id],
    queryFn: async () => (await ok(client.api.quotes[':id'].$get({ param: { id } }))).json(),
  })

export const quoteDefaultsQuery = queryOptions({
  queryKey: ['quotes', 'defaults'],
  queryFn: async () => (await ok(client.api.quotes.defaults.$get())).json(),
  staleTime: 0,
})

export type QuoteList = InferResponseType<typeof client.api.quotes.$get, 200>

export type Tone = 'neutral' | 'info' | 'ok' | 'err' | 'warn'

const statusMeta: Record<QuoteStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  sent: { label: 'Terkirim', tone: 'info' },
  accepted: { label: 'Disetujui', tone: 'ok' },
  rejected: { label: 'Ditolak', tone: 'err' },
  cancelled: { label: 'Dibatalkan', tone: 'neutral' },
  superseded: { label: 'Direvisi', tone: 'neutral' },
}

/** A sent quote past its validity date reads as expired; the stored status stays `sent`. */
export function quoteStatusMeta(status: QuoteStatus, validUntil: string, today: string) {
  if (status === 'sent' && validUntil < today)
    return { label: 'Kedaluwarsa', tone: 'warn' as const }
  return statusMeta[status]
}

export const taxModeLabel = {
  ppn_dpp_nilai_lain: 'PPN 12% · DPP nilai lain 11/12',
  ppn: 'PPN 12% dari harga penuh',
  none: 'Tanpa PPN',
} as const

export const commonUnits = ['m', 'm1', 'm²', 'kg', 'unit', 'set', 'ls', 'btg', 'lbr', 'titik']

const longDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })

/** "7 Des 2026" from "2026-12-07". */
export const formatDate = (isoDate: string) => longDate.format(new Date(`${isoDate}T00:00:00Z`))

const jakartaDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeZone: 'Asia/Jakarta',
})

/** Calendar date of a timestamp as seen in Jakarta. */
export const formatTimestampDate = (iso: string) => jakartaDate.format(new Date(iso))

const jakartaDateTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
})

/** "8 Des 2026, 14.03" in Jakarta time. */
export const formatTimestamp = (iso: string) => jakartaDateTime.format(new Date(iso))

const relative = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' })

/** "5 menit yang lalu", "kemarin"; the date itself after a week. */
export function formatRelative(iso: string, now = Date.now()) {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000)
  if (minutes > -1) return 'baru saja'
  if (minutes > -60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours > -24) return relative.format(hours, 'hour')
  const days = Math.round(hours / 24)
  if (days > -7) return relative.format(days, 'day')
  return formatTimestampDate(iso)
}

/** Public page a customer opens to view and answer a quote. */
export const quoteLinkUrl = (token: string) => `${window.location.origin}/p/${token}`

/** Subject line of a quote email. */
export const quoteEmailSubject = (quote: { number: string; subject: string }) =>
  `Penawaran ${quote.number} – ${quote.subject}`

/** Email body that goes out with the link, signed by the person sending it. */
export function quoteEmailText(quote: {
  number: string
  subject: string
  total: string
  validUntil: string
  attention: string | null
  customerName: string
  companyName: string
  senderName: string
  url: string
  attachPdf: boolean
}) {
  return [
    `Yth. ${quote.attention ?? quote.customerName},`,
    '',
    `Bersama email ini kami sampaikan penawaran harga no. ${quote.number} untuk ${quote.subject}, dengan total ${formatRupiah(quote.total)}, berlaku sampai ${formatDate(quote.validUntil)}.`,
    '',
    quote.attachPdf
      ? 'Penawaran lengkap terlampir dalam PDF. Bapak/Ibu juga bisa melihat dan menyetujuinya langsung lewat link berikut:'
      : 'Bapak/Ibu bisa melihat penawaran lengkap dan menyetujuinya langsung lewat link berikut:',
    quote.url,
    '',
    'Terima kasih atas kesempatannya. Kami tunggu kabar baiknya.',
    '',
    'Hormat kami,',
    quote.senderName,
    quote.companyName,
  ].join('\n')
}

/** WhatsApp message that goes out with the link. */
export function quoteWhatsappText(quote: {
  number: string
  subject: string
  total: string
  validUntil: string
  attention: string | null
  customerName: string
  companyName: string
  url: string
}) {
  return [
    `Yth. ${quote.attention ?? quote.customerName},`,
    '',
    `Berikut penawaran harga dari ${quote.companyName}:`,
    `No. ${quote.number}`,
    `Perihal: ${quote.subject}`,
    `Total: ${formatRupiah(quote.total)}`,
    `Berlaku s.d. ${formatDate(quote.validUntil)}`,
    '',
    'Detail penawaran dan persetujuan bisa dilihat di link berikut:',
    quote.url,
    '',
    'Terima kasih.',
  ].join('\n')
}
