import type { JobKind } from '@fabrikasi/core/costing'
import { formatDecimalInput } from '@fabrikasi/core/money'
import type { EstimateInput, EstimateLineInput } from '@fabrikasi/core/schemas'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'

export const materialsQuery = queryOptions({
  queryKey: ['costing', 'materials'],
  queryFn: async () => (await ok(client.api.materials.$get())).json(),
})

export const serviceRatesQuery = queryOptions({
  queryKey: ['costing', 'rates'],
  queryFn: async () => (await ok(client.api['service-rates'].$get())).json(),
})

export const estimatesQuery = (query: { kind?: JobKind } = {}) =>
  queryOptions({
    queryKey: ['costing', 'estimates', query],
    queryFn: async () => (await ok(client.api.estimates.$get({ query }))).json(),
  })

export const estimateQuery = (id: string, version?: number) =>
  queryOptions({
    queryKey: ['costing', 'estimate', id, version ?? 'latest'],
    queryFn: async () =>
      (
        await ok(
          client.api.estimates[':id'].$get({
            param: { id },
            query: version ? { version: String(version) } : {},
          }),
        )
      ).json(),
  })

export const estimateTemplatesQuery = queryOptions({
  queryKey: ['costing', 'templates'],
  queryFn: async () => (await ok(client.api['estimate-templates'].$get())).json(),
})

export const projectBudgetQuery = (projectId: string) =>
  queryOptions({
    queryKey: ['costing', 'project', projectId],
    queryFn: async () =>
      (await ok(client.api.estimates.project[':id'].$get({ param: { id: projectId } }))).json(),
  })

export type MaterialList = InferResponseType<typeof client.api.materials.$get, 200>
export type Material = MaterialList[number]
export type ServiceRate = InferResponseType<
  (typeof client.api)['service-rates']['$get'],
  200
>[number]
export type EstimateList = InferResponseType<typeof client.api.estimates.$get, 200>
export type EstimateDetail = InferResponseType<(typeof client.api.estimates)[':id']['$get'], 200>
export type EstimateLine = EstimateDetail['version']['lines'][number]
export type TemplateList = InferResponseType<(typeof client.api)['estimate-templates']['$get'], 200>

const optional = (value: string | null) => (value === null ? '' : formatDecimalInput(value))

export function lineToInput(line: EstimateLine): EstimateLineInput {
  return {
    section: line.section,
    materialId: line.materialId ?? '',
    description: line.description,
    basis: line.basis,
    length: optional(line.length),
    width: optional(line.width),
    qty: line.basis === 'per_kg' ? '1' : formatDecimalInput(line.qty),
    unit: line.unit,
    unitPrice: formatDecimalInput(line.unitPrice),
    wastePercent: formatDecimalInput(line.wastePercent),
  }
}

export function estimateToInput(e: EstimateDetail): EstimateInput {
  return {
    name: e.name,
    kind: e.kind,
    customerId: e.customerId ?? '',
    overheadPercent: formatDecimalInput(e.version.overheadPercent),
    markupPercent: formatDecimalInput(e.version.markupPercent),
    roundingStep: e.version.roundingStep,
    notes: e.version.notes ?? '',
    lines: e.version.lines.map(lineToInput),
  }
}

/** "14 kg/m · batang 12 m" for a profile, "78,5 kg/m² · lembar 1,22 × 2,44 m" for a plate. */
export function materialSize(m: {
  form: 'length' | 'sheet' | 'unit'
  weightPerUnit: string | null
  stockLength: string | null
  sheetWidth: string | null
  sheetLength: string | null
}) {
  const n = (v: string | null) => (v === null ? '?' : formatDecimalInput(v))
  if (m.form === 'length') return `${n(m.weightPerUnit)} kg/m · batang ${n(m.stockLength)} m`
  if (m.form === 'sheet') {
    return `${n(m.weightPerUnit)} kg/m² · lembar ${n(m.sheetWidth)} × ${n(m.sheetLength)} m`
  }
  return m.weightPerUnit ? `${n(m.weightPerUnit)} kg/satuan` : ''
}

/** Rounding options for the selling price. */
export const roundingLabel = (step: number) =>
  step === 0 ? 'Tanpa pembulatan' : `Ke atas, kelipatan ${formatDecimalInput(String(step))}`
