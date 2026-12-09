import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import type { Tone } from './quotes'

export const stockQuery = queryOptions({
  queryKey: ['stock', 'list'],
  queryFn: async () => (await ok(client.api.stock.$get())).json(),
})

export const stockItemQuery = (id: string) =>
  queryOptions({
    queryKey: ['stock', 'item', id],
    queryFn: async () => (await ok(client.api.stock[':id'].$get({ param: { id } }))).json(),
  })

export type OffcutView = 'available' | 'all'

export const offcutsQuery = (view: OffcutView = 'available') =>
  queryOptions({
    queryKey: ['stock', 'offcuts', view],
    queryFn: async () => (await ok(client.api.stock.offcuts.$get({ query: { view } }))).json(),
  })

export const projectStockQuery = (id: string) =>
  queryOptions({
    queryKey: ['stock', 'project', id],
    queryFn: async () => (await ok(client.api.stock.project[':id'].$get({ param: { id } }))).json(),
  })

export type StockRow = InferResponseType<typeof client.api.stock.$get, 200>['rows'][number]
export type StockItemDetail = InferResponseType<(typeof client.api.stock)[':id']['$get'], 200>
export type Offcut = InferResponseType<typeof client.api.stock.offcuts.$get, 200>[number]

export const movementMeta: Record<
  StockItemDetail['movements'][number]['kind'],
  { label: string; tone: Tone }
> = {
  purchase: { label: 'Dari PO', tone: 'info' },
  in: { label: 'Masuk', tone: 'ok' },
  use: { label: 'Ambil', tone: 'warn' },
  return: { label: 'Kembali', tone: 'ok' },
  adjust: { label: 'Opname', tone: 'neutral' },
}

export const offcutStatusMeta: Record<Offcut['status'], { label: string; tone: Tone }> = {
  available: { label: 'Tersedia', tone: 'ok' },
  used: { label: 'Terpakai', tone: 'neutral' },
  scrapped: { label: 'Dibuang', tone: 'neutral' },
}

/** PO lines that are a service or a charge, not goods to keep. */
export const notStocked = (unit: string) => /^(ls|lot|paket|jasa|trip|rit)$/i.test(unit.trim())
