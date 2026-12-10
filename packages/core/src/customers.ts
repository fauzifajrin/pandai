import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { asc, type Column, eq, sql, type Table } from 'drizzle-orm'
import { DomainError } from './errors'
import type { CustomerData } from './schemas'

const { basts, customers, deliveryOrders, estimates, invoices, projects, quotes } = schema

type Defaulted = 'pkp' | 'taxIdKind' | 'nitku' | 'vatCollector'

/** A customer as written; `pkp` defaults to non-PKP and the faktur fields to an NPWP buyer. */
export type CustomerWrite = Omit<CustomerData, Defaulted> & Partial<Pick<CustomerData, Defaulted>>

const countWhere = (table: Table, column: Column) =>
  sql`(select count(*) from ${table} where ${column} = ${customers.id})`

/** Documents that point at the customer; a customer in use can't be deleted. */
const uses = sql<number>`(${sql.join(
  [
    countWhere(quotes, quotes.customerId),
    countWhere(estimates, estimates.customerId),
    countWhere(projects, projects.customerId),
    countWhere(invoices, invoices.customerId),
    countWhere(deliveryOrders, deliveryOrders.customerId),
    countWhere(basts, basts.customerId),
  ],
  sql` + `,
)})::int`

/** Tenant scoping comes from RLS on `tx`; no tenant filter is needed here. */
export function listCustomers(tx: Tx) {
  return tx
    .select({
      id: customers.id,
      name: customers.name,
      contactName: customers.contactName,
      phone: customers.phone,
      email: customers.email,
      address: customers.address,
      npwp: customers.npwp,
      pkp: customers.pkp,
      taxIdKind: customers.taxIdKind,
      nitku: customers.nitku,
      vatCollector: customers.vatCollector,
      createdAt: customers.createdAt,
      updatedAt: customers.updatedAt,
      uses,
    })
    .from(customers)
    .orderBy(asc(customers.name))
}

export async function createCustomer(tx: Tx, data: CustomerWrite) {
  const [row] = await tx.insert(customers).values(data).returning()
  if (!row) throw new Error('createCustomer: insert returned no row')
  return row
}

export async function updateCustomer(tx: Tx, id: string, data: CustomerData) {
  const [row] = await tx.update(customers).set(data).where(eq(customers.id, id)).returning()
  if (!row) throw new DomainError('not_found', 'Pelanggan tidak ditemukan')
  return row
}

/** Deletes a customer no document uses yet, e.g. one added by mistake. */
export async function deleteCustomer(tx: Tx, id: string) {
  const [row] = await tx.select({ uses }).from(customers).where(eq(customers.id, id)).for('update')
  if (!row) throw new DomainError('not_found', 'Pelanggan tidak ditemukan')
  if (row.uses > 0) {
    throw new DomainError(
      'invalid_state',
      `Pelanggan sudah dipakai di ${row.uses} dokumen, jadi tidak bisa dihapus.`,
    )
  }
  // A lead that was turned into this customer simply loses the link.
  await tx.update(schema.leads).set({ customerId: null }).where(eq(schema.leads.customerId, id))
  await tx.delete(customers).where(eq(customers.id, id))
}
