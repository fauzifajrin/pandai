import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { asc } from 'drizzle-orm'
import type { CustomerData } from './schemas'

const { customers } = schema

/** Tenant scoping comes from RLS on `tx`; no tenant filter is needed here. */
export function listCustomers(tx: Tx) {
  return tx.select().from(customers).orderBy(asc(customers.name))
}

export async function createCustomer(tx: Tx, data: CustomerData) {
  const [row] = await tx.insert(customers).values(data).returning()
  if (!row) throw new Error('createCustomer: insert returned no row')
  return row
}
