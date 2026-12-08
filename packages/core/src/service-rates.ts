// The labor and service rate catalog: upah, subkon and transport prices the
// tenant picks on estimate lines instead of typing them each time.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { asc, eq, sql } from 'drizzle-orm'
import type { RateBasis, RateSection } from './costing'
import { DomainError } from './errors'
import type { MaterialPricesData, ServiceRateData } from './schemas'

const { serviceRates } = schema

export interface CatalogRate {
  code: string
  section: RateSection
  name: string
  basis: RateBasis
  unit: string
}

const rate = (
  code: string,
  section: RateSection,
  name: string,
  unit: string,
  basis: RateBasis = 'unit',
): CatalogRate => ({ code, section, name, basis, unit: basis === 'per_kg' ? 'kg' : unit })

/** Common rates every tenant starts with, priced at 0 until the tenant fills them in. */
export const builtinRates: CatalogRate[] = [
  rate('labor-fabrication', 'labor', 'Upah fabrikasi', 'kg', 'per_kg'),
  rate('labor-erection', 'labor', 'Upah pemasangan (erection)', 'kg', 'per_kg'),
  rate('labor-install-m2', 'labor', 'Upah pemasangan per m²', 'm²'),
  rate('labor-welder-day', 'labor', 'Tukang las (harian)', 'HOK'),
  rate('labor-helper-day', 'labor', 'Kenek / helper (harian)', 'HOK'),
  rate('labor-painting-m2', 'labor', 'Upah pengecatan', 'm²'),
  rate('sub-galvanize', 'subcontract', 'Galvanis hot-dip', 'kg', 'per_kg'),
  rate('sub-sandblast', 'subcontract', 'Sandblasting', 'm²'),
  rate('sub-plasma-cut', 'subcontract', 'Potong CNC plasma / laser', 'm'),
  rate('sub-bending', 'subcontract', 'Tekuk plat (bending)', 'm'),
  rate('sub-machining', 'subcontract', 'Bubut / machining', 'jam'),
  rate('transport-pickup', 'transport', 'Pengiriman pick-up', 'rit'),
  rate('transport-engkel', 'transport', 'Pengiriman truk engkel', 'rit'),
  rate('transport-fuso', 'transport', 'Pengiriman truk fuso', 'rit'),
  rate('transport-crane', 'transport', 'Sewa crane', 'hari'),
  rate('transport-scaffolding', 'transport', 'Sewa scaffolding', 'set'),
]

/** Gives a tenant the built-in rates the first time the catalog is opened. */
export async function ensureServiceRates(tx: Tx) {
  const [any] = await tx
    .select({ id: serviceRates.id })
    .from(serviceRates)
    .where(sql`${serviceRates.code} is not null`)
    .limit(1)
  if (any) return
  await tx.insert(serviceRates).values(builtinRates).onConflictDoNothing()
}

const columns = {
  id: serviceRates.id,
  code: serviceRates.code,
  section: serviceRates.section,
  name: serviceRates.name,
  basis: serviceRates.basis,
  unit: serviceRates.unit,
  price: serviceRates.price,
  notes: serviceRates.notes,
  active: serviceRates.active,
  updatedAt: serviceRates.updatedAt,
}

/** The rate catalog by section, then name. */
export async function listServiceRates(tx: Tx) {
  await ensureServiceRates(tx)
  return (
    await tx
      .select(columns)
      .from(serviceRates)
      .orderBy(asc(serviceRates.section), asc(serviceRates.name))
  ).map((r) => ({ ...r, section: r.section as RateSection, basis: r.basis as RateBasis }))
}

async function getServiceRate(tx: Tx, id: string) {
  const [row] = await tx.select(columns).from(serviceRates).where(eq(serviceRates.id, id))
  if (!row) throw new DomainError('not_found', 'Tarif tidak ditemukan')
  return { ...row, section: row.section as RateSection, basis: row.basis as RateBasis }
}

export async function createServiceRate(tx: Tx, data: ServiceRateData) {
  const [row] = await tx.insert(serviceRates).values(data).returning({ id: serviceRates.id })
  if (!row) throw new Error('createServiceRate: insert returned no row')
  return getServiceRate(tx, row.id)
}

export async function updateServiceRate(tx: Tx, id: string, data: ServiceRateData) {
  const [row] = await tx
    .update(serviceRates)
    .set(data)
    .where(eq(serviceRates.id, id))
    .returning({ id: serviceRates.id })
  if (!row) throw new DomainError('not_found', 'Tarif tidak ditemukan')
  return getServiceRate(tx, id)
}

/** Sets many prices at once, as typed in the catalog table. */
export async function updateServiceRatePrices(tx: Tx, { prices }: MaterialPricesData) {
  let updated = 0
  for (const { id, price } of prices) {
    const rows = await tx
      .update(serviceRates)
      .set({ price })
      .where(eq(serviceRates.id, id))
      .returning({ id: serviceRates.id })
    updated += rows.length
  }
  return { updated }
}

/**
 * Deletes the tenant's own rate. Estimate lines copy a rate's values, so no
 * estimate changes. Built-in rates are deactivated instead, so they aren't
 * seeded again.
 */
export async function deleteServiceRate(tx: Tx, id: string) {
  const current = await getServiceRate(tx, id)
  if (current.code) {
    throw new DomainError('invalid_state', 'Tarif bawaan tidak bisa dihapus. Nonaktifkan saja.')
  }
  await tx.delete(serviceRates).where(eq(serviceRates.id, id))
}
