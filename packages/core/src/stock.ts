// Warehouse stock: items with a balance made of movements, material taken for
// (and brought back from) projects at the average cost, stock counts, goods
// arriving on POs bought for the warehouse, and leftover pieces (offcuts).
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { toAmount } from './money'
import { todayIn } from './numbering'
import type {
  OffcutData,
  OffcutStatusInput,
  StockItemCreateData,
  StockItemData,
  StockMoveData,
} from './schemas'

const {
  materials,
  offcuts,
  projects,
  purchaseOrderItems,
  purchaseOrders,
  purchaseReceipts,
  stockItems,
  stockMovements,
  user,
} = schema

const D = Decimal.clone({ precision: 40 })

type Actor = { userId: string }
type View = { showValue: boolean }

/** Balance and average cost per item. The average is over everything bought or counted in with a price. */
function totalsSubquery(tx: Tx) {
  const priced = sql`${stockMovements.kind} in ('purchase', 'in') and ${stockMovements.unitCost} is not null`
  return tx
    .select({
      stockItemId: stockMovements.stockItemId,
      balance: sql<string>`sum(${stockMovements.qty})`.as('balance'),
      pricedQty: sql<string>`sum(${stockMovements.qty}) filter (where ${priced})`.as('priced_qty'),
      pricedValue:
        sql<string>`sum(${stockMovements.qty} * ${stockMovements.unitCost}) filter (where ${priced})`.as(
          'priced_value',
        ),
      lastMovedOn: sql<string>`max(${stockMovements.date})::text`.as('last_moved_on'),
    })
    .from(stockMovements)
    .groupBy(stockMovements.stockItemId)
    .as('totals')
}

const averageOf = (pricedQty: string | null, pricedValue: string | null) =>
  pricedQty && new D(pricedQty).gt(0) && pricedValue
    ? toAmount(new D(pricedValue).dividedBy(pricedQty))
    : null

export async function listStock(tx: Tx, { showValue }: View) {
  const totals = totalsSubquery(tx)
  const rows = await tx
    .select({
      id: stockItems.id,
      name: stockItems.name,
      unit: stockItems.unit,
      materialId: stockItems.materialId,
      minQty: stockItems.minQty,
      location: stockItems.location,
      active: stockItems.active,
      balance: sql<string>`coalesce(${totals.balance}, 0)::numeric(14,3)::text`,
      pricedQty: totals.pricedQty,
      pricedValue: totals.pricedValue,
      lastMovedOn: totals.lastMovedOn,
    })
    .from(stockItems)
    .leftJoin(totals, eq(totals.stockItemId, stockItems.id))
    .orderBy(desc(stockItems.active), asc(stockItems.name))
  let value = new D(0)
  const items = rows.map(({ pricedQty, pricedValue, ...row }) => {
    const avgCost = averageOf(pricedQty, pricedValue)
    const itemValue =
      avgCost && new D(row.balance).gt(0) ? toAmount(new D(row.balance).times(avgCost)) : null
    if (itemValue) value = value.plus(itemValue)
    const low = row.active && row.minQty !== null && new D(row.balance).lte(row.minQty)
    return showValue
      ? { ...row, avgCost, value: itemValue, low }
      : { ...row, avgCost: null, value: null, low }
  })
  return {
    rows: items,
    value: showValue ? toAmount(value) : null,
    low: items.filter((i) => i.low).length,
  }
}

async function itemTotals(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      balance: sql<string>`coalesce(sum(${stockMovements.qty}), 0)::numeric(14,3)::text`,
      pricedQty: sql<
        string | null
      >`sum(${stockMovements.qty}) filter (where ${stockMovements.kind} in ('purchase', 'in') and ${stockMovements.unitCost} is not null)`,
      pricedValue: sql<
        string | null
      >`sum(${stockMovements.qty} * ${stockMovements.unitCost}) filter (where ${stockMovements.kind} in ('purchase', 'in') and ${stockMovements.unitCost} is not null)`,
    })
    .from(stockMovements)
    .where(eq(stockMovements.stockItemId, id))
  return {
    balance: row?.balance ?? '0.000',
    avgCost: averageOf(row?.pricedQty ?? null, row?.pricedValue ?? null),
  }
}

export async function getStockItem(tx: Tx, id: string, { showValue }: View) {
  const [item] = await tx.select().from(stockItems).where(eq(stockItems.id, id))
  if (!item) throw new DomainError('not_found', 'Barang stok tidak ditemukan')
  const totals = await itemTotals(tx, id)
  const movements = await tx
    .select({
      id: stockMovements.id,
      date: stockMovements.date,
      kind: stockMovements.kind,
      qty: stockMovements.qty,
      unitCost: stockMovements.unitCost,
      notes: stockMovements.notes,
      project: { id: projects.id, number: projects.number, name: projects.name },
      purchase: { id: purchaseOrders.id, number: purchaseOrders.number },
      createdByName: user.name,
      createdAt: stockMovements.createdAt,
    })
    .from(stockMovements)
    .leftJoin(projects, eq(projects.id, stockMovements.projectId))
    .leftJoin(purchaseReceipts, eq(purchaseReceipts.id, stockMovements.purchaseReceiptId))
    .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseReceipts.purchaseOrderId))
    .leftJoin(user, eq(user.id, stockMovements.createdBy))
    .where(eq(stockMovements.stockItemId, id))
    .orderBy(desc(stockMovements.date), desc(stockMovements.createdAt))
  const [material] = item.materialId
    ? await tx
        .select({ id: materials.id, name: materials.name, spec: materials.spec })
        .from(materials)
        .where(eq(materials.id, item.materialId))
    : []
  return {
    ...item,
    material: material ?? null,
    balance: totals.balance,
    avgCost: showValue ? totals.avgCost : null,
    value:
      showValue && totals.avgCost && new D(totals.balance).gt(0)
        ? toAmount(new D(totals.balance).times(totals.avgCost))
        : null,
    movements: movements.map((m) => ({
      ...m,
      unitCost: showValue ? m.unitCost : null,
      project: m.project?.id ? m.project : null,
      purchase: m.purchase?.id ? m.purchase : null,
    })),
  }
}

async function assertMaterial(tx: Tx, materialId: string | null) {
  if (!materialId) return
  const [m] = await tx
    .select({ id: materials.id })
    .from(materials)
    .where(eq(materials.id, materialId))
  if (!m) throw new DomainError('invalid_input', 'Material tidak ditemukan di katalog')
}

async function assertNameFree(tx: Tx, name: string, unit: string, except?: string) {
  const [taken] = await tx
    .select({ id: stockItems.id })
    .from(stockItems)
    .where(
      and(
        sql`lower(${stockItems.name}) = lower(${name})`,
        eq(stockItems.unit, unit),
        except ? sql`${stockItems.id} <> ${except}` : undefined,
      ),
    )
    .limit(1)
  if (taken) {
    throw new DomainError('invalid_input', `"${name}" (${unit}) sudah ada di stok`)
  }
}

export async function createStockItem(tx: Tx, data: StockItemCreateData, actor: Actor) {
  const { openingQty, openingCost, ...fields } = data
  await assertMaterial(tx, fields.materialId ?? null)
  await assertNameFree(tx, fields.name, fields.unit)
  const [row] = await tx.insert(stockItems).values(fields).returning({ id: stockItems.id })
  if (!row) throw new Error('createStockItem: insert returned no row')
  if (new D(openingQty).gt(0)) {
    await tx.insert(stockMovements).values({
      stockItemId: row.id,
      date: todayIn(),
      kind: 'in',
      qty: openingQty,
      unitCost: openingCost,
      notes: 'Stok awal',
      createdBy: actor.userId,
    })
  }
  return row
}

export async function updateStockItem(tx: Tx, id: string, data: StockItemData) {
  const [item] = await tx
    .select({ id: stockItems.id })
    .from(stockItems)
    .where(eq(stockItems.id, id))
  if (!item) throw new DomainError('not_found', 'Barang stok tidak ditemukan')
  await assertMaterial(tx, data.materialId ?? null)
  await assertNameFree(tx, data.name, data.unit, id)
  await tx.update(stockItems).set(data).where(eq(stockItems.id, id))
}

/** Only items never bought on a PO or taken for a project; the rest are deactivated. */
export async function deleteStockItem(tx: Tx, id: string) {
  const [item] = await tx
    .select({ id: stockItems.id })
    .from(stockItems)
    .where(eq(stockItems.id, id))
  if (!item) throw new DomainError('not_found', 'Barang stok tidak ditemukan')
  const [used] = await tx
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.stockItemId, id),
        inArray(stockMovements.kind, ['purchase', 'use', 'return']),
      ),
    )
    .limit(1)
  if (used) {
    throw new DomainError(
      'invalid_state',
      'Barang ini sudah punya riwayat pembelian atau pemakaian. Nonaktifkan saja.',
    )
  }
  await tx.delete(stockItems).where(eq(stockItems.id, id))
}

async function lockItem(tx: Tx, id: string) {
  const [item] = await tx.select().from(stockItems).where(eq(stockItems.id, id)).for('update')
  if (!item) throw new DomainError('not_found', 'Barang stok tidak ditemukan')
  return item
}

async function usableProject(tx: Tx, projectId: string) {
  const [project] = await tx
    .select({ status: projects.status })
    .from(projects)
    .where(eq(projects.id, projectId))
  if (!project) throw new DomainError('invalid_input', 'Proyek tidak ditemukan')
  if (project.status === 'cancelled') {
    throw new DomainError('invalid_input', 'Proyek ini sudah dibatalkan')
  }
}

/** What a project took of an item, less what it brought back, and at what cost. */
async function projectNet(tx: Tx, stockItemId: string, projectId: string) {
  const [row] = await tx
    .select({
      qty: sql<string>`coalesce(-sum(${stockMovements.qty}), 0)::text`,
      value: sql<string>`coalesce(-sum(${stockMovements.qty} * coalesce(${stockMovements.unitCost}, 0)), 0)::text`,
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.stockItemId, stockItemId),
        eq(stockMovements.projectId, projectId),
        inArray(stockMovements.kind, ['use', 'return']),
      ),
    )
  return { qty: row?.qty ?? '0', value: row?.value ?? '0' }
}

const fmt = (value: Decimal.Value) => new D(value).toDecimalPlaces(3).toString().replace('.', ',')

/**
 * Records a change by hand: stock in, taken for a project, brought back from a
 * project, or a stock count. The balance never goes below zero.
 */
export async function moveStock(tx: Tx, id: string, data: StockMoveData, actor: Actor) {
  const item = await lockItem(tx, id)
  const { balance, avgCost } = await itemTotals(tx, id)
  const base = {
    stockItemId: id,
    date: data.date,
    notes: data.notes,
    createdBy: actor.userId,
  }
  if (data.kind === 'in') {
    await tx
      .insert(stockMovements)
      .values({ ...base, kind: 'in', qty: data.qty, unitCost: data.unitCost })
  } else if (data.kind === 'use') {
    const projectId = data.projectId as string
    await usableProject(tx, projectId)
    if (new D(data.qty).gt(balance)) {
      throw new DomainError('invalid_input', `Stok tinggal ${fmt(balance)} ${item.unit}`)
    }
    await tx.insert(stockMovements).values({
      ...base,
      kind: 'use',
      qty: new D(data.qty).neg().toFixed(),
      unitCost: avgCost,
      projectId,
    })
  } else if (data.kind === 'return') {
    const projectId = data.projectId as string
    const net = await projectNet(tx, id, projectId)
    if (new D(data.qty).gt(net.qty)) {
      throw new DomainError(
        'invalid_input',
        new D(net.qty).gt(0)
          ? `Proyek ini baru ambil ${fmt(net.qty)} ${item.unit}`
          : 'Proyek ini belum pernah ambil barang ini dari gudang',
      )
    }
    // Back at what the project was charged for it, so its cost drops by exactly that.
    const unitCost = new D(net.qty).gt(0) ? toAmount(new D(net.value).dividedBy(net.qty)) : avgCost
    await tx
      .insert(stockMovements)
      .values({ ...base, kind: 'return', qty: data.qty, unitCost, projectId })
  } else {
    const diff = new D(data.qty).minus(balance)
    if (diff.isZero()) {
      throw new DomainError('invalid_input', 'Jumlahnya sama dengan stok tercatat')
    }
    await tx.insert(stockMovements).values({
      ...base,
      kind: 'adjust',
      qty: diff.toFixed(),
      notes: data.notes ?? `Opname: tercatat ${fmt(balance)}, dihitung ${fmt(data.qty)}`,
    })
  }
}

/** Undoes a movement recorded by hand; goods from a PO are undone on the PO. */
export async function deleteStockMovement(tx: Tx, id: string, movementId: string) {
  const item = await lockItem(tx, id)
  const [movement] = await tx
    .select()
    .from(stockMovements)
    .where(and(eq(stockMovements.id, movementId), eq(stockMovements.stockItemId, id)))
  if (!movement) throw new DomainError('not_found', 'Catatan stok tidak ditemukan')
  if (movement.kind === 'purchase') {
    throw new DomainError(
      'invalid_state',
      'Barang ini datang dari PO. Hapus penerimaannya di PO kalau salah catat.',
    )
  }
  const { balance } = await itemTotals(tx, id)
  const after = new D(balance).minus(movement.qty)
  if (after.isNegative()) {
    throw new DomainError(
      'invalid_state',
      `Stok jadi minus (${fmt(after)} ${item.unit}). Hapus dulu pemakaian setelahnya.`,
    )
  }
  // A project can't end up having brought back more than it took.
  if (movement.projectId && (movement.kind === 'use' || movement.kind === 'return')) {
    const net = await projectNet(tx, id, movement.projectId)
    const netAfter = new D(net.qty).plus(movement.qty)
    if (netAfter.isNegative()) {
      throw new DomainError(
        'invalid_state',
        `Proyek ini jadi mengembalikan lebih banyak dari yang diambil (${fmt(netAfter)} ${item.unit}). Hapus dulu pengembaliannya.`,
      )
    }
  }
  await tx.delete(stockMovements).where(eq(stockMovements.id, movementId))
}

// ── Goods from POs ──

/** The stock item a PO line lands on: by catalog item, else by name and unit; made when missing. */
async function stockItemFor(
  tx: Tx,
  line: { materialId: string | null; description: string; unit: string },
) {
  if (line.materialId) {
    const [byMaterial] = await tx
      .select({ id: stockItems.id })
      .from(stockItems)
      .where(and(eq(stockItems.materialId, line.materialId), eq(stockItems.unit, line.unit)))
      .limit(1)
    if (byMaterial) return byMaterial.id
  }
  const [byName] = await tx
    .select({ id: stockItems.id })
    .from(stockItems)
    .where(
      and(
        sql`lower(${stockItems.name}) = lower(${line.description})`,
        eq(stockItems.unit, line.unit),
      ),
    )
    .limit(1)
  if (byName) return byName.id
  const [created] = await tx
    .insert(stockItems)
    .values({ name: line.description, unit: line.unit, materialId: line.materialId })
    .returning({ id: stockItems.id })
  if (!created) throw new Error('stockItemFor: insert returned no row')
  return created.id
}

/** Puts goods that arrived on a PO into stock at the price paid per unit (before PPN). */
export async function stockFromReceipt(
  tx: Tx,
  receipt: { id: string; date: string },
  lines: { itemId: string; qty: string }[],
  actor: Actor,
) {
  if (lines.length === 0) return
  const items = await tx
    .select()
    .from(purchaseOrderItems)
    .where(
      inArray(
        purchaseOrderItems.id,
        lines.map((l) => l.itemId),
      ),
    )
  for (const line of lines) {
    const item = items.find((i) => i.id === line.itemId)
    if (!item) continue
    const stockItemId = await stockItemFor(tx, item)
    await tx.insert(stockMovements).values({
      stockItemId,
      date: receipt.date,
      kind: 'purchase',
      qty: line.qty,
      unitCost: toAmount(new D(item.amount).dividedBy(item.qty)),
      purchaseReceiptId: receipt.id,
      createdBy: actor.userId,
    })
  }
}

/** Refuses undoing a delivery whose goods were already taken out of stock. */
export async function assertReceiptStockRemovable(tx: Tx, receiptId: string) {
  const rows = await tx
    .select({
      stockItemId: stockMovements.stockItemId,
      qty: stockMovements.qty,
      name: stockItems.name,
      unit: stockItems.unit,
    })
    .from(stockMovements)
    .innerJoin(stockItems, eq(stockItems.id, stockMovements.stockItemId))
    .where(eq(stockMovements.purchaseReceiptId, receiptId))
  // Several PO lines can land on one stock item: what goes is their sum.
  const byItem = new Map<string, (typeof rows)[number]>()
  for (const row of rows) {
    const seen = byItem.get(row.stockItemId)
    byItem.set(
      row.stockItemId,
      seen ? { ...seen, qty: new D(seen.qty).plus(row.qty).toFixed() } : row,
    )
  }
  for (const row of byItem.values()) {
    const { balance } = await itemTotals(tx, row.stockItemId)
    if (new D(balance).minus(row.qty).isNegative()) {
      throw new DomainError(
        'invalid_state',
        `${row.name} dari penerimaan ini sudah terpakai (stok tinggal ${fmt(balance)} ${row.unit}).`,
      )
    }
  }
}

// ── Projects ──

/** Material a project took from the warehouse, less what it brought back. */
export async function projectStockUsage(tx: Tx, projectId: string, { showValue }: View) {
  const rows = await tx
    .select({
      stockItemId: stockItems.id,
      name: stockItems.name,
      unit: stockItems.unit,
      qty: sql<string>`(-sum(${stockMovements.qty}))::numeric(14,3)::text`,
      value: sql<string>`(-sum(${stockMovements.qty} * coalesce(${stockMovements.unitCost}, 0)))::numeric(15,2)::text`,
      lastOn: sql<string>`max(${stockMovements.date})::text`,
    })
    .from(stockMovements)
    .innerJoin(stockItems, eq(stockItems.id, stockMovements.stockItemId))
    .where(
      and(eq(stockMovements.projectId, projectId), inArray(stockMovements.kind, ['use', 'return'])),
    )
    .groupBy(stockItems.id, stockItems.name, stockItems.unit)
    .orderBy(asc(stockItems.name))
  const total = rows.reduce((sum, r) => sum.plus(r.value), new D(0))
  const usedOffcuts = await tx
    .select({
      id: offcuts.id,
      description: offcuts.description,
      size: offcuts.size,
      qty: offcuts.qty,
    })
    .from(offcuts)
    .where(eq(offcuts.usedProjectId, projectId))
    .orderBy(asc(offcuts.description))
  return {
    rows: rows.map((r) => (showValue ? r : { ...r, value: null })),
    total: showValue ? toAmount(total) : null,
    offcuts: usedOffcuts,
  }
}

/** The warehouse material cost on a project, for its cost summary. */
export async function projectStockCost(tx: Tx, projectId: string) {
  const [row] = await tx
    .select({
      value: sql<string>`coalesce(-sum(${stockMovements.qty} * coalesce(${stockMovements.unitCost}, 0)), 0)::numeric(15,2)::text`,
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.projectId, projectId),
        inArray(stockMovements.kind, ['use', 'return']),
        isNotNull(stockMovements.unitCost),
      ),
    )
  return row?.value ?? '0.00'
}

// ── Offcuts ──

export async function listOffcuts(tx: Tx, { view }: { view: 'available' | 'all' }) {
  const rows = await tx
    .select({
      id: offcuts.id,
      description: offcuts.description,
      size: offcuts.size,
      qty: offcuts.qty,
      location: offcuts.location,
      status: offcuts.status,
      notes: offcuts.notes,
      usedOn: offcuts.usedOn,
      materialId: offcuts.materialId,
      sourceProjectId: offcuts.sourceProjectId,
      sourceProject: sql<{ id: string; number: string; name: string } | null>`(
        select json_build_object('id', p.id, 'number', p.number, 'name', p.name)
        from ${projects} p where p.id = ${offcuts.sourceProjectId}
      )`,
      usedProject: sql<{ id: string; number: string; name: string } | null>`(
        select json_build_object('id', p.id, 'number', p.number, 'name', p.name)
        from ${projects} p where p.id = ${offcuts.usedProjectId}
      )`,
      createdAt: offcuts.createdAt,
    })
    .from(offcuts)
    .where(view === 'available' ? eq(offcuts.status, 'available') : undefined)
    .orderBy(asc(offcuts.description), desc(offcuts.createdAt))
  return rows
}

async function assertOffcutProjects(tx: Tx, data: OffcutData) {
  await assertMaterial(tx, data.materialId ?? null)
  if (data.sourceProjectId) {
    const [p] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, data.sourceProjectId))
    if (!p) throw new DomainError('invalid_input', 'Proyek tidak ditemukan')
  }
}

export async function createOffcut(tx: Tx, data: OffcutData, actor: Actor) {
  await assertOffcutProjects(tx, data)
  const [row] = await tx
    .insert(offcuts)
    .values({ ...data, createdBy: actor.userId })
    .returning({ id: offcuts.id })
  if (!row) throw new Error('createOffcut: insert returned no row')
  return row
}

async function getOffcut(tx: Tx, id: string) {
  const [row] = await tx.select().from(offcuts).where(eq(offcuts.id, id)).for('update')
  if (!row) throw new DomainError('not_found', 'Sisa potongan tidak ditemukan')
  return row
}

export async function updateOffcut(tx: Tx, id: string, data: OffcutData) {
  await getOffcut(tx, id)
  await assertOffcutProjects(tx, data)
  await tx.update(offcuts).set(data).where(eq(offcuts.id, id))
}

/** Used on a project, thrown away, or back on the shelf after a mistake. */
export async function setOffcutStatus(tx: Tx, id: string, input: OffcutStatusInput) {
  const current = await getOffcut(tx, id)
  if (input.action === 'restore') {
    if (current.status === 'available') {
      throw new DomainError('invalid_state', 'Sisa potongan ini masih tersedia')
    }
    await tx
      .update(offcuts)
      .set({ status: 'available', usedProjectId: null, usedOn: null })
      .where(eq(offcuts.id, id))
    return
  }
  if (current.status !== 'available') {
    throw new DomainError('invalid_state', 'Sisa potongan ini sudah tidak tersedia')
  }
  if (input.action === 'use') {
    await usableProject(tx, input.projectId)
    await tx
      .update(offcuts)
      .set({ status: 'used', usedProjectId: input.projectId, usedOn: input.date })
      .where(eq(offcuts.id, id))
  } else {
    await tx.update(offcuts).set({ status: 'scrapped' }).where(eq(offcuts.id, id))
  }
}

export async function deleteOffcut(tx: Tx, id: string) {
  await getOffcut(tx, id)
  await tx.delete(offcuts).where(eq(offcuts.id, id))
}
