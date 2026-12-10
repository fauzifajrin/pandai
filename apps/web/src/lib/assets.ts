import type { DueState } from '@fabrikasi/core/asset-meta'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import type { Tone } from './quotes'

export const assetsQuery = queryOptions({
  queryKey: ['assets', 'list'],
  queryFn: async () => (await ok(client.api.assets.$get())).json(),
})

export const assetQuery = (id: string) =>
  queryOptions({
    queryKey: ['assets', 'item', id],
    queryFn: async () => (await ok(client.api.assets[':id'].$get({ param: { id } }))).json(),
  })

export const projectAssetsQuery = (id: string) =>
  queryOptions({
    queryKey: ['assets', 'project', id],
    queryFn: async () =>
      (await ok(client.api.assets.project[':id'].$get({ param: { id } }))).json(),
  })

export type AssetRow = InferResponseType<typeof client.api.assets.$get, 200>['rows'][number]
export type AssetDetail = InferResponseType<(typeof client.api.assets)[':id']['$get'], 200>
export type AssetSchedule = AssetDetail['schedules'][number]

export const assetStatusTone: Record<AssetDetail['status'], Tone> = {
  active: 'ok',
  repair: 'warn',
  broken: 'err',
  retired: 'neutral',
}

export const dueMeta: Record<DueState, { label: string; tone: Tone }> = {
  overdue: { label: 'Sudah waktunya', tone: 'err' },
  soon: { label: 'Segera', tone: 'warn' },
  ok: { label: 'Terjadwal', tone: 'neutral' },
  none: { label: 'Tidak ada jadwal', tone: 'neutral' },
}
