// Purchase orders (PO) to vendors: priced per piece or per kg, received in one
// or more deliveries, and paid from Kas. What is still unpaid is the payable
// (hutang) to the vendor.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { createCashTransaction } from './cash'
import { DomainError } from './errors'
import { toAmount } from './money'
import { addDays, todayIn } from './numbering'
import { purchaseLineAmount, purchaseTotals } from './purchasing'
import type {
  PurchaseData,
  PurchasePaymentData,
  PurchaseReceiveData,
  PurchaseStatus,
} from './schemas'
import { allocateNumber, getTenantSettings } from './settings'
import { assertReceiptStockRemovable, stockFromReceipt } from './stock'

const {
  cashAccounts,
  cashTransactions,
  files,
  materials,
  projects,
  purchaseOrderItems,
  purchaseOrders,
  purchaseReceiptItems,
  purchaseReceipts,
  stockMovements,
  vendors,
} = schema

const D = Decimal.clone({ precision: 40 })

export type PurchaseActor = { userId: string; name: string }

/** Printed on a new PO when the tenant hasn't written its own terms. */
export const defaultPurchaseTerms = [
  'Barang dikirim sesuai spesifikasi, jumlah dan jadwal di PO ini.',
  'Setiap pengiriman disertai surat jalan yang mencantumkan nomor PO.',
  'Pembayaran sesuai kesepakatan setelah barang diterima lengkap.',
].join('\n')

/** Money paid per PO from Kas. */
function paidSubquery(tx: Tx) {
  return tx
    .select({
      purchaseOrderId: cashTransactions.purchaseOrderId,
      paid: sql<string>`sum(${cashTransactions.amount})`.as('paid'),
    })
    .from(cashTransactions)
    .where(eq(cashTransactions.direction, 'out'))
    .groupBy(cashTransactions.purchaseOrderId)
    .as('paid')
}

/** Ordered and not cancelled: what the tenant owes the vendor for. */
const owing: PurchaseStatus[] = ['ordered', 'partial', 'received']

export async function listPurchases(tx: Tx, { view }: { view: 'open' | 'payable' | 'all' }) {
  const paid = paidSubquery(tx)
  const received = tx
    .select({
      purchaseOrderId: purchaseOrderItems.purchaseOrderId,
      ordered: sql<string>`sum(${purchaseOrderItems.qty})`.as('ordered'),
      received: sql<string>`sum(${purchaseOrderItems.receivedQty})`.as('received'),
    })
    .from(purchaseOrderItems)
    .groupBy(purchaseOrderItems.purchaseOrderId)
    .as('received')
  const paidAmount = sql<string>`coalesce(${paid.paid}, 0)::numeric(15,2)::text`
  const where =
    view === 'open'
      ? inArray(purchaseOrders.status, ['draft', 'ordered', 'partial'])
      : view === 'payable'
        ? and(
            inArray(purchaseOrders.status, owing),
            sql`${purchaseOrders.total} > coalesce(${paid.paid}, 0)`,
          )
        : undefined
  const rows = await tx
    .select({
      id: purchaseOrders.id,
      number: purchaseOrders.number,
      status: purchaseOrders.status,
      vendorId: purchaseOrders.vendorId,
      vendorName: sql<string>`${purchaseOrders.vendorSnapshot}->>'name'`,
      project: {
        id: projects.id,
        number: projects.number,
        name: projects.name,
      },
      issueDate: purchaseOrders.issueDate,
      expectedDate: purchaseOrders.expectedDate,
      total: purchaseOrders.total,
      paid: paidAmount,
      orderedQty: sql<string>`coalesce(${received.ordered}, 0)::text`,
      receivedQty: sql<string>`coalesce(${received.received}, 0)::text`,
    })
    .from(purchaseOrders)
    .leftJoin(paid, eq(paid.purchaseOrderId, purchaseOrders.id))
    .leftJoin(received, eq(received.purchaseOrderId, purchaseOrders.id))
    .leftJoin(projects, eq(projects.id, purchaseOrders.projectId))
    .where(where)
    .orderBy(desc(purchaseOrders.issueDate), desc(purchaseOrders.number))

  const [summary] = await tx
    .select({
      payable: sql<string>`coalesce(sum(greatest(${purchaseOrders.total} - coalesce(${paid.paid}, 0), 0)), 0)::numeric(15,2)::text`,
    })
    .from(purchaseOrders)
    .leftJoin(paid, eq(paid.purchaseOrderId, purchaseOrders.id))
    .where(inArray(purchaseOrders.status, owing))
  return { rows, payable: summary?.payable ?? '0.00' }
}

export async function getPurchase(tx: Tx, id: string) {
  const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id))
  if (!po) throw new DomainError('not_found', 'PO tidak ditemukan')
  const items = await tx
    .select()
    .from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.purchaseOrderId, id))
    .orderBy(asc(purchaseOrderItems.position))
  const receipts = await tx
    .select({
      id: purchaseReceipts.id,
      date: purchaseReceipts.date,
      reference: purchaseReceipts.reference,
      notes: purchaseReceipts.notes,
      file: { id: files.id, name: files.name },
      createdAt: purchaseReceipts.createdAt,
    })
    .from(purchaseReceipts)
    .leftJoin(files, eq(files.id, purchaseReceipts.fileId))
    .where(eq(purchaseReceipts.purchaseOrderId, id))
    .orderBy(desc(purchaseReceipts.date), desc(purchaseReceipts.createdAt))
  const receiptLines = receipts.length
    ? await tx
        .select({
          receiptId: purchaseReceiptItems.receiptId,
          itemId: purchaseReceiptItems.purchaseOrderItemId,
          qty: purchaseReceiptItems.qty,
        })
        .from(purchaseReceiptItems)
        .where(
          inArray(
            purchaseReceiptItems.receiptId,
            receipts.map((r) => r.id),
          ),
        )
    : []
  const stocked = receipts.length
    ? await tx
        .selectDistinct({ receiptId: stockMovements.purchaseReceiptId })
        .from(stockMovements)
        .where(
          inArray(
            stockMovements.purchaseReceiptId,
            receipts.map((r) => r.id),
          ),
        )
    : []
  const payments = await tx
    .select({
      id: cashTransactions.id,
      date: cashTransactions.date,
      amount: cashTransactions.amount,
      accountName: cashAccounts.name,
      receiptFileId: cashTransactions.receiptFileId,
    })
    .from(cashTransactions)
    .innerJoin(cashAccounts, eq(cashAccounts.id, cashTransactions.accountId))
    .where(and(eq(cashTransactions.purchaseOrderId, id), eq(cashTransactions.direction, 'out')))
    .orderBy(asc(cashTransactions.date), asc(cashTransactions.createdAt))
  const [project] = po.projectId
    ? await tx
        .select({ id: projects.id, number: projects.number, name: projects.name })
        .from(projects)
        .where(eq(projects.id, po.projectId))
    : []
  const [vendor] = await tx
    .select({ id: vendors.id, name: vendors.name, active: vendors.active })
    .from(vendors)
    .where(eq(vendors.id, po.vendorId))
  const paid = toAmount(payments.reduce((sum, p) => sum.plus(p.amount), new D(0)))
  const outstanding =
    po.status === 'draft' || po.status === 'cancelled'
      ? '0.00'
      : toAmount(Decimal.max(new D(po.total).minus(paid), 0))
  return {
    ...po,
    vendor: vendor ?? null,
    project: project ?? null,
    items,
    receipts: receipts.map((r) => ({
      ...r,
      file: r.file?.id ? r.file : null,
      lines: receiptLines.filter((l) => l.receiptId === r.id),
      stocked: stocked.some((s) => s.receiptId === r.id),
    })),
    payments,
    paid,
    outstanding,
  }
}

/** Starting values for a new PO. */
export async function purchaseDefaults(tx: Tx) {
  const settings = await getTenantSettings(tx)
  const issueDate = todayIn()
  return {
    issueDate,
    expectedDate: addDays(issueDate, 7),
    terms: settings.purchaseTerms || defaultPurchaseTerms,
  }
}

async function usableVendorSnapshot(tx: Tx, vendorId: string, unlessCurrent?: string) {
  const [vendor] = await tx.select().from(vendors).where(eq(vendors.id, vendorId))
  if (!vendor) throw new DomainError('invalid_input', 'Vendor tidak ditemukan')
  if (!vendor.active && vendorId !== unlessCurrent) {
    throw new DomainError('invalid_input', `Vendor "${vendor.name}" sudah nonaktif`)
  }
  return {
    name: vendor.name,
    address: vendor.address,
    contactName: vendor.contactName,
    phone: vendor.phone,
  }
}

async function assertPurchaseProject(tx: Tx, projectId: string | null) {
  if (!projectId) return
  const [project] = await tx
    .select({ status: projects.status })
    .from(projects)
    .where(eq(projects.id, projectId))
  if (!project) throw new DomainError('invalid_input', 'Proyek tidak ditemukan')
  if (project.status === 'cancelled') {
    throw new DomainError('invalid_input', 'Proyek ini sudah dibatalkan')
  }
}

async function assertMaterials(tx: Tx, items: PurchaseData['items']) {
  const ids = [...new Set(items.flatMap((i) => (i.materialId ? [i.materialId] : [])))]
  if (ids.length === 0) return
  const found = await tx
    .select({ id: materials.id })
    .from(materials)
    .where(inArray(materials.id, ids))
  if (found.length !== ids.length) {
    throw new DomainError('invalid_input', 'Material tidak ditemukan di katalog')
  }
}

async function insertItems(tx: Tx, purchaseOrderId: string, items: PurchaseData['items']) {
  await tx.insert(purchaseOrderItems).values(
    items.map((item, position) => ({
      purchaseOrderId,
      position,
      materialId: item.materialId,
      description: item.description,
      basis: item.basis,
      qty: item.qty,
      unit: item.unit,
      weightPerUnit: item.weightPerUnit,
      unitPrice: item.unitPrice,
      amount: purchaseLineAmount(item),
    })),
  )
}

export async function createPurchase(tx: Tx, data: PurchaseData, actor: PurchaseActor) {
  const vendorSnapshot = await usableVendorSnapshot(tx, data.vendorId)
  await assertPurchaseProject(tx, data.projectId)
  await assertMaterials(tx, data.items)
  const settings = await getTenantSettings(tx)
  const number = await allocateNumber(tx, {
    docType: 'purchase',
    format: settings.purchaseNumberFormat,
    reset: settings.purchaseNumberReset,
    code: settings.documentCode,
    date: data.issueDate,
    label: 'PO',
    isTaken: async (candidate) => {
      const [taken] = await tx
        .select({ id: purchaseOrders.id })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.number, candidate))
        .limit(1)
      return Boolean(taken)
    },
  })
  const { items, ...fields } = data
  const [row] = await tx
    .insert(purchaseOrders)
    .values({
      ...fields,
      ...purchaseTotals(items, data.taxRate),
      number,
      vendorSnapshot,
      createdBy: actor.userId,
    })
    .returning({ id: purchaseOrders.id })
  if (!row) throw new Error('createPurchase: insert returned no row')
  await insertItems(tx, row.id, items)
  return getPurchase(tx, row.id)
}

async function lockPurchase(tx: Tx, id: string) {
  const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).for('update')
  if (!po) throw new DomainError('not_found', 'PO tidak ditemukan')
  return po
}

export async function updatePurchase(tx: Tx, id: string, data: PurchaseData) {
  const po = await lockPurchase(tx, id)
  if (po.status !== 'draft') {
    throw new DomainError('invalid_state', 'Hanya PO draft yang bisa diubah')
  }
  const vendorSnapshot = await usableVendorSnapshot(tx, data.vendorId, po.vendorId)
  await assertPurchaseProject(tx, data.projectId)
  await assertMaterials(tx, data.items)
  const { items, ...fields } = data
  await tx
    .update(purchaseOrders)
    .set({ ...fields, ...purchaseTotals(items, data.taxRate), vendorSnapshot })
    .where(eq(purchaseOrders.id, id))
  await tx.delete(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, id))
  await insertItems(tx, id, items)
  return getPurchase(tx, id)
}

export async function deletePurchase(tx: Tx, id: string) {
  const po = await lockPurchase(tx, id)
  if (po.status !== 'draft') {
    throw new DomainError('invalid_state', 'PO yang sudah dipesan dibatalkan, tidak dihapus')
  }
  await tx.delete(purchaseOrders).where(eq(purchaseOrders.id, id))
}

/** Marks a draft as sent to the vendor; the vendor details are taken fresh. */
export async function orderPurchase(tx: Tx, id: string) {
  const po = await lockPurchase(tx, id)
  if (po.status !== 'draft') throw new DomainError('invalid_state', 'PO ini sudah dipesan')
  const vendorSnapshot = await usableVendorSnapshot(tx, po.vendorId)
  await tx
    .update(purchaseOrders)
    .set({ status: 'ordered', orderedAt: new Date(), vendorSnapshot })
    .where(eq(purchaseOrders.id, id))
  return getPurchase(tx, id)
}

export async function cancelPurchase(tx: Tx, id: string, reason: string | null) {
  const po = await lockPurchase(tx, id)
  if (po.status !== 'draft' && po.status !== 'ordered') {
    throw new DomainError(
      'invalid_state',
      po.status === 'cancelled'
        ? 'PO ini sudah dibatalkan'
        : 'Barang sudah ada yang diterima, PO tidak bisa dibatalkan',
    )
  }
  const [payment] = await tx
    .select({ id: cashTransactions.id })
    .from(cashTransactions)
    .where(eq(cashTransactions.purchaseOrderId, id))
    .limit(1)
  if (payment) {
    throw new DomainError(
      'invalid_state',
      'PO ini sudah dibayar. Hapus pembayarannya di Kas dulu kalau memang batal.',
    )
  }
  await tx
    .update(purchaseOrders)
    .set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: reason })
    .where(eq(purchaseOrders.id, id))
  return getPurchase(tx, id)
}

/** Status from what has arrived so far. */
async function refreshReceivedStatus(tx: Tx, id: string) {
  const items = await tx
    .select({ qty: purchaseOrderItems.qty, receivedQty: purchaseOrderItems.receivedQty })
    .from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.purchaseOrderId, id))
  const any = items.some((i) => new D(i.receivedQty).gt(0))
  const all = items.every((i) => new D(i.receivedQty).gte(i.qty))
  const status: PurchaseStatus = all ? 'received' : any ? 'partial' : 'ordered'
  await tx.update(purchaseOrders).set({ status }).where(eq(purchaseOrders.id, id))
}

/** Records goods that arrived; never more than is still outstanding per line. */
export async function receivePurchase(
  tx: Tx,
  id: string,
  data: PurchaseReceiveData,
  actor: PurchaseActor,
) {
  const po = await lockPurchase(tx, id)
  if (po.status !== 'ordered' && po.status !== 'partial') {
    throw new DomainError(
      'invalid_state',
      po.status === 'draft'
        ? 'Pesan PO ini dulu sebelum mencatat barang datang'
        : po.status === 'received'
          ? 'Semua barang di PO ini sudah diterima'
          : 'PO ini sudah dibatalkan',
    )
  }
  if (data.fileId) {
    const [file] = await tx
      .select({ kind: files.kind })
      .from(files)
      .where(eq(files.id, data.fileId))
    if (!file) throw new DomainError('invalid_input', 'File tidak ditemukan. Unggah ulang filenya.')
  }
  const items = await tx
    .select()
    .from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.purchaseOrderId, id))
  const lines = data.items.filter((l) => new D(l.qty).gt(0))
  // The same PO line listed twice counts once, with both quantities.
  const arriving = new Map<string, Decimal>()
  for (const line of lines) {
    arriving.set(line.itemId, (arriving.get(line.itemId) ?? new D(0)).plus(line.qty))
  }
  for (const [itemId, qty] of arriving) {
    const item = items.find((i) => i.id === itemId)
    if (!item) throw new DomainError('invalid_input', 'Barang tidak ada di PO ini')
    const left = new D(item.qty).minus(item.receivedQty)
    if (qty.gt(left)) {
      throw new DomainError(
        'invalid_input',
        `${item.description}: sisa yang belum diterima ${left.toString()} ${item.unit}`,
      )
    }
  }
  const [receipt] = await tx
    .insert(purchaseReceipts)
    .values({
      purchaseOrderId: id,
      date: data.date,
      reference: data.reference,
      notes: data.notes,
      fileId: data.fileId,
      createdBy: actor.userId,
    })
    .returning({ id: purchaseReceipts.id })
  if (!receipt) throw new Error('receivePurchase: insert returned no row')
  await tx
    .insert(purchaseReceiptItems)
    .values(
      lines.map((l) => ({ receiptId: receipt.id, purchaseOrderItemId: l.itemId, qty: l.qty })),
    )
  for (const line of lines) {
    await tx
      .update(purchaseOrderItems)
      .set({ receivedQty: sql`${purchaseOrderItems.receivedQty} + ${line.qty}::numeric` })
      .where(eq(purchaseOrderItems.id, line.itemId))
  }
  // Goods bought for the warehouse (no project) can go into stock line by line.
  if (!po.projectId) {
    await stockFromReceipt(
      tx,
      { id: receipt.id, date: data.date },
      lines.filter((l) => l.toStock),
      actor,
    )
  }
  await refreshReceivedStatus(tx, id)
  return { purchase: await getPurchase(tx, id), receiptId: receipt.id }
}

/** Undoes a delivery recorded by mistake. */
export async function deletePurchaseReceipt(tx: Tx, id: string, receiptId: string) {
  const po = await lockPurchase(tx, id)
  if (po.status === 'cancelled') throw new DomainError('invalid_state', 'PO ini sudah dibatalkan')
  const lines = await tx
    .select({ itemId: purchaseReceiptItems.purchaseOrderItemId, qty: purchaseReceiptItems.qty })
    .from(purchaseReceiptItems)
    .innerJoin(purchaseReceipts, eq(purchaseReceipts.id, purchaseReceiptItems.receiptId))
    .where(and(eq(purchaseReceipts.id, receiptId), eq(purchaseReceipts.purchaseOrderId, id)))
  if (lines.length === 0) throw new DomainError('not_found', 'Penerimaan tidak ditemukan')
  await assertReceiptStockRemovable(tx, receiptId)
  for (const line of lines) {
    await tx
      .update(purchaseOrderItems)
      .set({ receivedQty: sql`${purchaseOrderItems.receivedQty} - ${line.qty}::numeric` })
      .where(eq(purchaseOrderItems.id, line.itemId))
  }
  await tx.delete(purchaseReceipts).where(eq(purchaseReceipts.id, receiptId))
  await refreshReceivedStatus(tx, id)
  return getPurchase(tx, id)
}

/**
 * Pays (part of) a PO from Kas: a money-out transaction to the vendor, on the
 * PO's project as material cost when it has one.
 */
export async function payPurchase(
  tx: Tx,
  id: string,
  data: PurchasePaymentData,
  actor: PurchaseActor,
) {
  await lockPurchase(tx, id)
  const po = await getPurchase(tx, id)
  if (!owing.includes(po.status)) {
    throw new DomainError(
      'invalid_state',
      po.status === 'draft' ? 'Pesan PO ini dulu sebelum dibayar' : 'PO ini sudah dibatalkan',
    )
  }
  if (new D(data.amount).gt(po.outstanding)) {
    throw new DomainError(
      'invalid_input',
      `Melebihi sisa tagihan PO (Rp ${new D(po.outstanding).toNumber().toLocaleString('id-ID')})`,
    )
  }
  const created = await createCashTransaction(
    tx,
    {
      direction: 'out',
      accountId: data.accountId,
      date: data.date,
      amount: data.amount,
      description: `Pembayaran ${po.number} · ${po.vendorSnapshot.name}`,
      categoryId: data.categoryId,
      projectId: po.projectId,
      costType: po.projectId ? 'material' : null,
      receiptFileId: data.receiptFileId,
      vendorId: po.vendorId,
    },
    { userId: actor.userId },
  )
  await tx
    .update(cashTransactions)
    .set({ purchaseOrderId: id })
    .where(eq(cashTransactions.id, created.id))
  return getPurchase(tx, id)
}
