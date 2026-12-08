import type { QuoteStatus } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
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
