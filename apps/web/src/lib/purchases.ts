import { formatDecimalInput } from '@fabrikasi/core/money'
import type { PurchaseInput, PurchaseStatus } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import type { Tone } from './quotes'

export type PurchaseView = 'open' | 'payable' | 'all'

export const purchasesQuery = (view: PurchaseView = 'open') =>
  queryOptions({
    queryKey: ['purchases', 'list', view],
    queryFn: async () => (await ok(client.api.purchases.$get({ query: { view } }))).json(),
  })

export const purchaseQuery = (id: string) =>
  queryOptions({
    queryKey: ['purchases', 'detail', id],
    queryFn: async () => (await ok(client.api.purchases[':id'].$get({ param: { id } }))).json(),
  })

export const purchaseDefaultsQuery = queryOptions({
  queryKey: ['purchases', 'defaults'],
  queryFn: async () => (await ok(client.api.purchases.defaults.$get())).json(),
  staleTime: 0,
})

export type PurchaseRow = InferResponseType<typeof client.api.purchases.$get, 200>['rows'][number]
export type PurchaseDetail = InferResponseType<(typeof client.api.purchases)[':id']['$get'], 200>

export const purchaseStatusMeta: Record<PurchaseStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  ordered: { label: 'Dipesan', tone: 'info' },
  partial: { label: 'Datang sebagian', tone: 'warn' },
  received: { label: 'Diterima', tone: 'ok' },
  cancelled: { label: 'Batal', tone: 'err' },
}

export const emptyPurchaseLine = (): PurchaseInput['items'][number] => ({
  materialId: null,
  description: '',
  basis: 'unit',
  qty: '1',
  unit: 'btg',
  weightPerUnit: '',
  unitPrice: '0',
})

/** A saved PO as form values, for editing a draft. */
export function purchaseFormValues(po: PurchaseDetail): PurchaseInput {
  return {
    vendorId: po.vendorId,
    projectId: po.projectId,
    issueDate: po.issueDate,
    expectedDate: po.expectedDate ?? '',
    taxRate: formatDecimalInput(po.taxRate),
    terms: po.terms ?? '',
    notes: po.notes ?? '',
    items: po.items.map((i) => ({
      materialId: i.materialId,
      description: i.description,
      basis: i.basis,
      qty: formatDecimalInput(i.qty),
      unit: i.unit,
      weightPerUnit: i.weightPerUnit ? formatDecimalInput(i.weightPerUnit) : '',
      unitPrice: formatDecimalInput(i.unitPrice),
    })),
  }
}
