import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { asc, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import type { VendorData } from './schemas'

const { cashTransactions, purchaseOrders, vendors } = schema

/** Vendors with how often and how much was paid to them, active ones first. */
export async function listVendors(tx: Tx) {
  const spend = tx
    .select({
      vendorId: cashTransactions.vendorId,
      payments: count().as('payments'),
      total: sql<string>`sum(${cashTransactions.amount})`.as('total'),
      lastPaidOn: sql<string>`max(${cashTransactions.date})::text`.as('last_paid_on'),
    })
    .from(cashTransactions)
    .where(eq(cashTransactions.direction, 'out'))
    .groupBy(cashTransactions.vendorId)
    .as('spend')
  // Still owed on ordered POs: their total less what Kas paid against them.
  const paidPerOrder = tx
    .select({
      purchaseOrderId: cashTransactions.purchaseOrderId,
      paid: sql<string>`sum(${cashTransactions.amount})`.as('po_paid'),
    })
    .from(cashTransactions)
    .where(eq(cashTransactions.direction, 'out'))
    .groupBy(cashTransactions.purchaseOrderId)
    .as('po_paid')
  const owed = tx
    .select({
      vendorId: purchaseOrders.vendorId,
      payable:
        sql<string>`sum(greatest(${purchaseOrders.total} - coalesce(${paidPerOrder.paid}, 0), 0))`.as(
          'payable',
        ),
    })
    .from(purchaseOrders)
    .leftJoin(paidPerOrder, eq(paidPerOrder.purchaseOrderId, purchaseOrders.id))
    .where(inArray(purchaseOrders.status, ['ordered', 'partial', 'received']))
    .groupBy(purchaseOrders.vendorId)
    .as('owed')
  return tx
    .select({
      id: vendors.id,
      name: vendors.name,
      supplies: vendors.supplies,
      contactName: vendors.contactName,
      phone: vendors.phone,
      email: vendors.email,
      address: vendors.address,
      npwp: vendors.npwp,
      bankName: vendors.bankName,
      bankAccount: vendors.bankAccount,
      bankHolder: vendors.bankHolder,
      notes: vendors.notes,
      active: vendors.active,
      createdAt: vendors.createdAt,
      payments: sql<number>`coalesce(${spend.payments}, 0)::int`,
      totalPaid: sql<string>`coalesce(${spend.total}, 0)::numeric(15,2)::text`,
      lastPaidOn: spend.lastPaidOn,
      payable: sql<string>`coalesce(${owed.payable}, 0)::numeric(15,2)::text`,
    })
    .from(vendors)
    .leftJoin(spend, eq(spend.vendorId, vendors.id))
    .leftJoin(owed, eq(owed.vendorId, vendors.id))
    .orderBy(desc(vendors.active), asc(vendors.name))
}

/** Names only, for pickers. */
export function vendorOptions(tx: Tx) {
  return tx
    .select({
      id: vendors.id,
      name: vendors.name,
      supplies: vendors.supplies,
      active: vendors.active,
    })
    .from(vendors)
    .orderBy(asc(vendors.name))
}

export async function getVendor(tx: Tx, id: string) {
  const [row] = await tx.select().from(vendors).where(eq(vendors.id, id))
  if (!row) throw new DomainError('not_found', 'Vendor tidak ditemukan')
  return row
}

export async function createVendor(tx: Tx, data: VendorData) {
  const [row] = await tx.insert(vendors).values(data).returning()
  if (!row) throw new Error('createVendor: insert returned no row')
  return row
}

export async function updateVendor(tx: Tx, id: string, data: VendorData) {
  const [row] = await tx.update(vendors).set(data).where(eq(vendors.id, id)).returning()
  if (!row) throw new DomainError('not_found', 'Vendor tidak ditemukan')
  return row
}

/** Deletes a vendor nothing was paid to; one with history is deactivated instead. */
export async function deleteVendor(tx: Tx, id: string) {
  await getVendor(tx, id)
  const [used] = await tx
    .select({ id: cashTransactions.id })
    .from(cashTransactions)
    .where(eq(cashTransactions.vendorId, id))
    .limit(1)
  const [ordered] = await tx
    .select({ id: purchaseOrders.id })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.vendorId, id))
    .limit(1)
  if (ordered) {
    throw new DomainError(
      'invalid_state',
      'Vendor sudah punya PO. Nonaktifkan saja supaya tidak muncul di pilihan.',
    )
  }
  if (used) {
    throw new DomainError(
      'invalid_state',
      'Vendor sudah punya transaksi di kas. Nonaktifkan saja supaya tidak muncul di pilihan.',
    )
  }
  await tx.delete(vendors).where(eq(vendors.id, id))
}

/**
 * Checks the vendor picked on a cash expense. An inactive vendor is only
 * accepted when the transaction already had it.
 */
export async function usableVendor(tx: Tx, id: string | null, unlessCurrent?: string | null) {
  if (!id) return
  const [vendor] = await tx
    .select({ name: vendors.name, active: vendors.active })
    .from(vendors)
    .where(eq(vendors.id, id))
  if (!vendor) throw new DomainError('invalid_input', 'Vendor tidak ditemukan')
  if (!vendor.active && id !== unlessCurrent) {
    throw new DomainError('invalid_input', `Vendor "${vendor.name}" sudah nonaktif`)
  }
}
