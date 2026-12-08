import {
  type BastStatus,
  bastStatusLabel,
  type DeliveryStatus,
  deliveryStatusLabel,
} from '@fabrikasi/core/handover'
import { formatDecimalInput } from '@fabrikasi/core/money'
import type { BastInput, DeliveryOrderInput } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import type { Tone } from './quotes'

export const deliveriesQuery = (query: { project?: string } = {}) =>
  queryOptions({
    queryKey: ['handovers', 'deliveries', query],
    queryFn: async () => (await ok(client.api.deliveries.$get({ query }))).json(),
  })

export const deliveryQuery = (id: string) =>
  queryOptions({
    queryKey: ['handovers', 'delivery', id],
    queryFn: async () => (await ok(client.api.deliveries[':id'].$get({ param: { id } }))).json(),
  })

export const deliveryDefaultsQuery = (project: string) =>
  queryOptions({
    queryKey: ['handovers', 'delivery-defaults', project],
    queryFn: async () =>
      (await ok(client.api.deliveries.defaults.$get({ query: { project } }))).json(),
    staleTime: 0,
  })

export const projectHandoversQuery = (id: string) =>
  queryOptions({
    queryKey: ['handovers', 'project', id],
    queryFn: async () =>
      (await ok(client.api.deliveries.project[':id'].$get({ param: { id } }))).json(),
  })

export const bastsQuery = (query: { project?: string; status?: BastStatus } = {}) =>
  queryOptions({
    queryKey: ['handovers', 'basts', query],
    queryFn: async () => (await ok(client.api.basts.$get({ query }))).json(),
  })

export const bastQuery = (id: string) =>
  queryOptions({
    queryKey: ['handovers', 'bast', id],
    queryFn: async () => (await ok(client.api.basts[':id'].$get({ param: { id } }))).json(),
  })

export const bastDefaultsQuery = (project: string) =>
  queryOptions({
    queryKey: ['handovers', 'bast-defaults', project],
    queryFn: async () => (await ok(client.api.basts.defaults.$get({ query: { project } }))).json(),
    staleTime: 0,
  })

export type DeliveryDetail = InferResponseType<(typeof client.api.deliveries)[':id']['$get'], 200>
export type DeliveryList = InferResponseType<typeof client.api.deliveries.$get, 200>
export type DeliveryProgress = DeliveryDetail['available']
export type BastDetail = InferResponseType<(typeof client.api.basts)[':id']['$get'], 200>
export type BastList = InferResponseType<typeof client.api.basts.$get, 200>

const deliveryTones: Record<DeliveryStatus, Tone> = {
  draft: 'neutral',
  sent: 'info',
  delivered: 'ok',
  cancelled: 'neutral',
}
export const deliveryStatusMeta = (status: DeliveryStatus) => ({
  label: deliveryStatusLabel[status],
  tone: deliveryTones[status],
})

const bastTones: Record<BastStatus, Tone> = { draft: 'neutral', signed: 'ok', cancelled: 'neutral' }
export const bastStatusMeta = (status: BastStatus) => ({
  label: bastStatusLabel[status],
  tone: bastTones[status],
})

/** A saved surat jalan as form values. */
export function deliveryToInput(order: DeliveryDetail): DeliveryOrderInput {
  return {
    projectId: order.project.id,
    date: order.date,
    shipTo: order.shipTo,
    recipientName: order.recipientName ?? '',
    recipientPhone: order.recipientPhone ?? '',
    vehicle: order.vehicle ?? '',
    driverName: order.driverName ?? '',
    notes: order.notes ?? '',
    items: order.items.map((i) => ({
      quoteItemId: i.quoteItemId,
      description: i.description,
      qty: formatDecimalInput(i.qty),
      unit: i.unit,
      notes: i.notes ?? '',
    })),
  }
}

/** A saved BAST as form values. */
export function bastToInput(bast: BastDetail): BastInput {
  return {
    projectId: bast.project.id,
    date: bast.date,
    scopeOfWork: bast.scopeOfWork,
    reference: bast.reference ?? '',
    progress: String(bast.progress),
    location: bast.location,
    party1Name: bast.party1Name,
    party1Title: bast.party1Title ?? '',
    party1Company: bast.party1Company,
    party1Address: bast.party1Address,
    party2Name: bast.party2Name,
    party2Title: bast.party2Title ?? '',
    party2Company: bast.party2Company,
    party2Address: bast.party2Address,
    notes: bast.notes ?? '',
  }
}
