import type { LeadSource, LeadStage } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import type { Tone } from './quotes'

export type LeadView = 'open' | 'closed' | 'all'

export const leadsQuery = (view: LeadView = 'open') =>
  queryOptions({
    queryKey: ['leads', 'list', view],
    queryFn: async () => (await ok(client.api.leads.$get({ query: { view } }))).json(),
  })

export const leadQuery = (id: string) =>
  queryOptions({
    queryKey: ['leads', 'detail', id],
    queryFn: async () => (await ok(client.api.leads[':id'].$get({ param: { id } }))).json(),
  })

export type LeadList = InferResponseType<typeof client.api.leads.$get, 200>
export type LeadRow = LeadList['rows'][number]
export type Lead = InferResponseType<(typeof client.api.leads)[':id']['$get'], 200>

/** The pipeline in order; `lost` sits outside it. */
export const leadPipeline = ['new', 'contacted', 'survey', 'quoted', 'won'] as const

export const leadStageMeta: Record<LeadStage, { label: string; tone: Tone; hint: string }> = {
  new: { label: 'Baru', tone: 'info', hint: 'Belum dihubungi' },
  contacted: { label: 'Dihubungi', tone: 'neutral', hint: 'Sudah ngobrol, kebutuhan dicatat' },
  survey: { label: 'Survey', tone: 'neutral', hint: 'Jadwal ukur di lokasi' },
  quoted: { label: 'Penawaran', tone: 'warn', hint: 'Penawaran sudah dibuat' },
  won: { label: 'Menang', tone: 'ok', hint: 'Penawaran disetujui' },
  lost: { label: 'Kalah', tone: 'err', hint: 'Tidak jadi' },
}

export const leadSourceLabel: Record<LeadSource, string> = {
  whatsapp: 'WhatsApp',
  website: 'Website',
  phone: 'Telepon',
  referral: 'Referensi',
  walk_in: 'Datang langsung',
  other: 'Lainnya',
}

/** Days the follow-up date is overdue (0 = today, negative = upcoming), or null. */
export function followUpDue(followUpOn: string | null, today: string) {
  if (!followUpOn) return null
  return Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${followUpOn}T00:00:00Z`)) / 86_400_000,
  )
}

export const leadTitle = (lead: { name: string; company: string | null }) =>
  lead.company ? `${lead.company}` : lead.name
