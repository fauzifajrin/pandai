import {
  type InvoiceDisplayStatus,
  type InvoiceKind,
  invoiceKindLabel,
  invoiceStatusLabel,
} from '@fabrikasi/core/invoicing'
import { formatDecimalInput } from '@fabrikasi/core/money'
import type { InvoiceInput, InvoiceListQuery, InvoiceView } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import type { Tone } from './quotes'

export const invoicesQuery = (query: Partial<InvoiceListQuery>) =>
  queryOptions({
    queryKey: ['invoices', 'list', query],
    queryFn: async () => (await ok(client.api.invoices.$get({ query }))).json(),
  })

export const invoiceAgingQuery = queryOptions({
  queryKey: ['invoices', 'aging'],
  queryFn: async () => (await ok(client.api.invoices.aging.$get())).json(),
})

export const invoiceQuery = (id: string) =>
  queryOptions({
    queryKey: ['invoices', 'detail', id],
    queryFn: async () => (await ok(client.api.invoices[':id'].$get({ param: { id } }))).json(),
  })

export const invoiceDefaultsQuery = (query: {
  term?: string
  quote?: string
  retention?: string
}) =>
  queryOptions({
    queryKey: ['invoices', 'defaults', query],
    queryFn: async () => (await ok(client.api.invoices.defaults.$get({ query }))).json(),
    staleTime: 0,
  })

export const paymentDefaultsQuery = (id: string) =>
  queryOptions({
    queryKey: ['invoices', 'payment-defaults', id],
    queryFn: async () =>
      (await ok(client.api.invoices[':id'].payments.defaults.$get({ param: { id } }))).json(),
    staleTime: 0,
  })

export const projectBillingQuery = (id: string) =>
  queryOptions({
    queryKey: ['invoices', 'project', id],
    queryFn: async () =>
      (await ok(client.api.invoices.project[':id'].$get({ param: { id } }))).json(),
  })

export type InvoiceDetail = InferResponseType<(typeof client.api.invoices)[':id']['$get'], 200>
export type InvoiceList = InferResponseType<typeof client.api.invoices.$get, 200>
export type InvoiceAging = InferResponseType<typeof client.api.invoices.aging.$get, 200>

const tones: Record<InvoiceDisplayStatus, Tone> = {
  draft: 'neutral',
  sent: 'info',
  partial: 'warn',
  paid: 'ok',
  cancelled: 'neutral',
  overdue: 'err',
}

export function invoiceStatusMeta(status: InvoiceDisplayStatus, daysOverdue = 0) {
  return {
    label:
      status === 'overdue' && daysOverdue > 0
        ? `Lewat ${daysOverdue} hari`
        : invoiceStatusLabel[status],
    tone: tones[status],
  }
}

export const invoiceViewLabel: Record<InvoiceView, string> = {
  all: 'Semua',
  open: 'Belum lunas',
  overdue: 'Lewat tempo',
  draft: 'Draft',
  paid: 'Lunas',
  cancelled: 'Batal',
}

export const kindLabel = (kind: InvoiceKind) => invoiceKindLabel[kind]

const input = (value: string) => formatDecimalInput(value)

/** An invoice as edit form values, with numbers the way people type them. */
export function invoiceToInput(invoice: InvoiceDetail): InvoiceInput {
  return {
    kind: invoice.kind,
    customerId: invoice.customerId,
    projectId: invoice.project?.id ?? null,
    termId: invoice.termId,
    quoteId: invoice.quote?.id ?? null,
    bastId: invoice.bastId ?? '',
    attention: invoice.attention ?? '',
    subject: invoice.subject,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    notes: invoice.notes ?? '',
    taxMode: invoice.taxMode,
    retentionPercent: input(invoice.retentionPercent),
    items: invoice.items.map((i) => ({
      description: i.description,
      details: i.details ?? '',
      qty: input(i.qty),
      unit: i.unit,
      unitPrice: input(i.unitPrice),
      discount: input(i.discount),
    })),
  }
}
