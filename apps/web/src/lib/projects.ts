import type { ProjectInput, ProjectStatus, ProjectView } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import type { Tone } from './quotes'

export const projectsQuery = (view: ProjectView = 'active') =>
  queryOptions({
    queryKey: ['projects', 'list', view],
    queryFn: async () => (await ok(client.api.projects.$get({ query: { view } }))).json(),
  })

export const projectQuery = (id: string) =>
  queryOptions({
    queryKey: ['projects', 'detail', id],
    queryFn: async () => (await ok(client.api.projects[':id'].$get({ param: { id } }))).json(),
  })

export const projectDefaultsQuery = (quoteId?: string) =>
  queryOptions({
    queryKey: ['projects', 'defaults', quoteId ?? null],
    queryFn: async () =>
      (await ok(client.api.projects.defaults.$get({ query: { quote: quoteId } }))).json(),
    staleTime: 0,
  })

/**
 * Accepted quotes with no project and no live invoice of their own: the next jobs to
 * start. The same rule the server applies when converting one.
 */
export const convertibleQuotesQuery = queryOptions({
  queryKey: ['quotes', 'list', 'accepted'],
  queryFn: async () => (await ok(client.api.quotes.$get({ query: { status: 'accepted' } }))).json(),
  select: (quotes) => quotes.filter((q) => !q.projectId && !q.invoiceId),
})

/** The working stages in order. `cancelled` sits outside the line. */
export const projectStages = [
  'preparation',
  'fabrication',
  'delivery',
  'completed',
  'retention',
  'closed',
] as const satisfies readonly ProjectStatus[]

export type ProjectList = InferResponseType<typeof client.api.projects.$get, 200>

export const projectStatusMeta: Record<ProjectStatus, { label: string; tone: Tone }> = {
  preparation: { label: 'Persiapan', tone: 'neutral' },
  fabrication: { label: 'Fabrikasi', tone: 'info' },
  delivery: { label: 'Kirim/Pasang', tone: 'info' },
  completed: { label: 'Selesai', tone: 'ok' },
  retention: { label: 'Retensi', tone: 'warn' },
  closed: { label: 'Tutup', tone: 'neutral' },
  cancelled: { label: 'Dibatalkan', tone: 'err' },
}

const running: ProjectStatus[] = ['preparation', 'fabrication', 'delivery']

/** Days past the target date while the work is still running, else 0. */
export function daysLate(
  project: { status: ProjectStatus; targetDate: string | null },
  today: string,
) {
  if (!project.targetDate || !running.includes(project.status)) return 0
  const diff = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${project.targetDate}T00:00:00Z`)
  return Math.max(0, Math.round(diff / 86_400_000))
}

type Term = ProjectInput['terms'][number]

/** Common payment schedules for fabrication work. */
export const termPresets: { label: string; terms: Term[] }[] = [
  {
    label: 'DP 30 · Progres 40 · Pelunasan 25 · Retensi 5',
    terms: [
      { label: 'DP', percent: '30', note: 'sebelum pekerjaan dimulai', requiresBast: false },
      { label: 'Progres', percent: '40', note: 'saat barang dikirim', requiresBast: false },
      { label: 'Pelunasan', percent: '25', note: 'setelah BAST', requiresBast: true },
      { label: 'Retensi', percent: '5', note: 'setelah masa pemeliharaan', requiresBast: false },
    ],
  },
  {
    label: 'DP 50 · Pelunasan 50',
    terms: [
      { label: 'DP', percent: '50', note: 'sebelum pekerjaan dimulai', requiresBast: false },
      { label: 'Pelunasan', percent: '50', note: 'setelah BAST', requiresBast: true },
    ],
  },
  {
    label: 'Lunas 100%',
    terms: [{ label: 'Pelunasan', percent: '100', note: 'setelah BAST', requiresBast: true }],
  },
]
