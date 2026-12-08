// Surat jalan (FR-DOC-1) and BAST (FR-DOC-2).
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { assertFileKind, fileSummary } from './files'
import type { BastStatus, DeliveryStatus } from './handover'
import { formatDecimalInput, formatQty } from './money'
import { todayIn } from './numbering'
import { setProjectStatus } from './projects'
import { type Actor, loadCustomerSnapshot } from './quotes'
import type {
  BastData,
  BastStatusChange,
  DeliveryOrderData,
  DeliveryStatusChange,
  ProjectStatus,
} from './schemas'
import { allocateNumber, getTenantSettings } from './settings'

const {
  basts,
  customers,
  deliveryOrderItems,
  deliveryOrders,
  invoices,
  organization,
  projects,
  quoteItems,
  quotes,
} = schema

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

type ProjectRow = typeof projects.$inferSelect

async function loadProject(tx: Tx, id: string) {
  const [project] = await tx.select().from(projects).where(eq(projects.id, id))
  if (!project) throw new DomainError('invalid_input', 'Proyek tidak ditemukan')
  return project
}

function assertProjectOpen(project: ProjectRow) {
  if (project.status === 'cancelled') {
    throw new DomainError('invalid_state', `Proyek ${project.number} sudah dibatalkan`)
  }
}

/**
 * Moves a project forward when a document shows it got there, e.g. the first
 * surat jalan puts a project in fabrication into delivery. Never moves back.
 */
async function advanceProject(
  tx: Tx,
  project: ProjectRow,
  to: ProjectStatus,
  from: readonly ProjectStatus[],
  note: string,
  actor: Actor,
) {
  const [current] = await tx
    .select({ status: projects.status })
    .from(projects)
    .where(eq(projects.id, project.id))
  if (!current || !from.includes(current.status)) return
  await setProjectStatus(tx, project.id, { status: to, note }, actor)
}

const projectSummary = (p: ProjectRow) => ({
  id: p.id,
  number: p.number,
  name: p.name,
  status: p.status,
})

// ── Surat jalan ──

/**
 * The quote lines of a project with how much of each is already on a surat
 * jalan that wasn't cancelled. Empty for a project made without a quote.
 */
export async function deliveryProgress(tx: Tx, project: ProjectRow, exceptOrderId?: string) {
  if (!project.quoteId) return []
  const items = await tx
    .select({
      id: quoteItems.id,
      description: quoteItems.description,
      qty: quoteItems.qty,
      unit: quoteItems.unit,
    })
    .from(quoteItems)
    .where(eq(quoteItems.quoteId, project.quoteId))
    .orderBy(asc(quoteItems.position))
  const shipped = await tx
    .select({
      quoteItemId: deliveryOrderItems.quoteItemId,
      status: deliveryOrders.status,
      qty: sql<string>`sum(${deliveryOrderItems.qty})`,
    })
    .from(deliveryOrderItems)
    .innerJoin(deliveryOrders, eq(deliveryOrders.id, deliveryOrderItems.deliveryOrderId))
    .where(
      and(
        eq(deliveryOrders.projectId, project.id),
        ne(deliveryOrders.status, 'cancelled'),
        exceptOrderId ? ne(deliveryOrders.id, exceptOrderId) : undefined,
      ),
    )
    .groupBy(deliveryOrderItems.quoteItemId, deliveryOrders.status)

  return items.map((item) => {
    const of = (status: DeliveryStatus) =>
      shipped.find((s) => s.quoteItemId === item.id && s.status === status)?.qty ?? '0'
    const delivered = new D(of('delivered'))
    const onTheWay = new D(of('sent'))
    const planned = new D(of('draft'))
    const remaining = D.max(0, new D(item.qty).minus(delivered).minus(onTheWay).minus(planned))
    return {
      quoteItemId: item.id,
      description: item.description,
      unit: item.unit,
      ordered: new D(item.qty).toFixed(3),
      delivered: delivered.toFixed(3),
      onTheWay: onTheWay.toFixed(3),
      planned: planned.toFixed(3),
      remaining: remaining.toFixed(3),
    }
  })
}

/** Lines from the quote must belong to the project and stay within what's left to send. */
async function checkDeliveryItems(
  tx: Tx,
  project: ProjectRow,
  items: DeliveryOrderData['items'],
  exceptOrderId?: string,
) {
  const progress = await deliveryProgress(tx, project, exceptOrderId)
  const totals = new Map<string, Decimal>()
  for (const item of items) {
    if (!item.quoteItemId) continue
    totals.set(item.quoteItemId, (totals.get(item.quoteItemId) ?? new D(0)).plus(item.qty))
  }
  for (const [quoteItemId, qty] of totals) {
    const line = progress.find((p) => p.quoteItemId === quoteItemId)
    if (!line) throw new DomainError('invalid_input', 'Barang itu bukan dari penawaran proyek ini')
    if (qty.gt(line.remaining)) {
      throw new DomainError(
        'invalid_input',
        `"${line.description}": sisa yang belum dikirim tinggal ${formatQty(line.remaining)} ${line.unit}`,
      )
    }
  }
}

async function lockDeliveryOrder(tx: Tx, id: string) {
  const [row] = await tx
    .select()
    .from(deliveryOrders)
    .where(eq(deliveryOrders.id, id))
    .for('update')
  if (!row) throw new DomainError('not_found', 'Surat jalan tidak ditemukan')
  return row
}

/** The quote's attention line, used as the expected receiver and the BAST's first party. */
async function quoteAttention(tx: Tx, project: ProjectRow) {
  if (!project.quoteId) return null
  const [quote] = await tx
    .select({ attention: quotes.attention, subject: quotes.subject })
    .from(quotes)
    .where(eq(quotes.id, project.quoteId))
  return quote ?? null
}

/** A new surat jalan for a project, with every line still left to send. */
export async function deliveryDefaults(tx: Tx, projectId: string) {
  const project = await loadProject(tx, projectId)
  assertProjectOpen(project)
  const [customer] = await tx
    .select({ name: customers.name, address: customers.address, phone: customers.phone })
    .from(customers)
    .where(eq(customers.id, project.customerId))
  const quote = await quoteAttention(tx, project)
  const progress = await deliveryProgress(tx, project)
  const open = progress.filter((p) => new D(p.remaining).gt(0))
  return {
    context: {
      project: projectSummary(project),
      customer: { name: customer?.name ?? '' },
      progress,
    },
    values: {
      projectId: project.id,
      date: todayIn(),
      shipTo: project.location ?? customer?.address ?? '',
      recipientName: quote?.attention ?? '',
      recipientPhone: customer?.phone ?? '',
      vehicle: '',
      driverName: '',
      notes: '',
      items:
        open.length > 0
          ? open.map((p) => ({
              quoteItemId: p.quoteItemId as string | null,
              description: p.description,
              qty: formatDecimalInput(p.remaining),
              unit: p.unit,
              notes: '',
            }))
          : [{ quoteItemId: null, description: '', qty: '1', unit: 'unit', notes: '' }],
    },
  }
}

function deliveryColumns(data: DeliveryOrderData) {
  return {
    date: data.date,
    shipTo: data.shipTo,
    recipientName: data.recipientName ?? null,
    recipientPhone: data.recipientPhone ?? null,
    vehicle: data.vehicle ?? null,
    driverName: data.driverName ?? null,
    notes: data.notes ?? null,
  }
}

async function insertDeliveryItems(tx: Tx, orderId: string, items: DeliveryOrderData['items']) {
  await tx.insert(deliveryOrderItems).values(
    items.map((item, index) => ({
      deliveryOrderId: orderId,
      position: index + 1,
      quoteItemId: item.quoteItemId,
      description: item.description,
      qty: item.qty,
      unit: item.unit,
      notes: item.notes ?? null,
    })),
  )
}

export async function createDeliveryOrder(tx: Tx, data: DeliveryOrderData, actor: Actor) {
  const project = await loadProject(tx, data.projectId)
  assertProjectOpen(project)
  // Serializes surat jalan for one project, so two can't both take the last units.
  await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, project.id))
    .for('update')
  await checkDeliveryItems(tx, project, data.items)
  const settings = await getTenantSettings(tx)
  const number = await allocateNumber(tx, {
    docType: 'delivery',
    format: settings.deliveryNumberFormat,
    reset: settings.deliveryNumberReset,
    code: settings.documentCode,
    date: data.date,
    label: 'surat jalan',
    isTaken: async (candidate) => {
      const [taken] = await tx
        .select({ id: deliveryOrders.id })
        .from(deliveryOrders)
        .where(eq(deliveryOrders.number, candidate))
        .limit(1)
      return Boolean(taken)
    },
  })
  const [row] = await tx
    .insert(deliveryOrders)
    .values({
      ...deliveryColumns(data),
      number,
      projectId: project.id,
      customerId: project.customerId,
      customerSnapshot: await loadCustomerSnapshot(tx, project.customerId),
      createdBy: actor.userId,
    })
    .returning({ id: deliveryOrders.id })
  if (!row) throw new Error('createDeliveryOrder: insert returned no row')
  await insertDeliveryItems(tx, row.id, data.items)
  return getDeliveryOrder(tx, row.id)
}

/** A draft, or one already on the road, can still be corrected. */
export async function updateDeliveryOrder(tx: Tx, id: string, data: DeliveryOrderData) {
  const current = await lockDeliveryOrder(tx, id)
  if (current.status === 'delivered' || current.status === 'cancelled') {
    throw new DomainError(
      'invalid_state',
      current.status === 'delivered'
        ? 'Surat jalan yang sudah diterima tidak bisa diubah'
        : 'Surat jalan yang dibatalkan tidak bisa diubah',
    )
  }
  if (data.projectId !== current.projectId) {
    throw new DomainError('invalid_input', 'Proyek surat jalan tidak bisa diganti')
  }
  const project = await loadProject(tx, current.projectId)
  await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, project.id))
    .for('update')
  await checkDeliveryItems(tx, project, data.items, id)
  await tx
    .update(deliveryOrders)
    .set({ ...deliveryColumns(data), updatedAt: new Date() })
    .where(eq(deliveryOrders.id, id))
  await tx.delete(deliveryOrderItems).where(eq(deliveryOrderItems.deliveryOrderId, id))
  await insertDeliveryItems(tx, id, data.items)
  return getDeliveryOrder(tx, id)
}

const beforeDelivery: readonly ProjectStatus[] = ['preparation', 'fabrication']

export async function setDeliveryStatus(
  tx: Tx,
  id: string,
  change: DeliveryStatusChange,
  actor: Actor,
) {
  const order = await lockDeliveryOrder(tx, id)
  const project = await loadProject(tx, order.projectId)
  const now = new Date()

  if (change.action === 'send') {
    if (order.status !== 'draft') {
      throw new DomainError('invalid_state', 'Surat jalan ini sudah dikirim')
    }
    await tx
      .update(deliveryOrders)
      .set({ status: 'sent', sentAt: now, updatedAt: now })
      .where(eq(deliveryOrders.id, id))
    await advanceProject(
      tx,
      project,
      'delivery',
      beforeDelivery,
      `Surat jalan ${order.number} dikirim`,
      actor,
    )
  } else if (change.action === 'deliver') {
    // Also used to correct the receipt or add the signed scan later.
    if (order.status === 'cancelled') {
      throw new DomainError('invalid_state', 'Surat jalan ini sudah dibatalkan')
    }
    await assertFileKind(tx, change.signedFileId, 'signed_document')
    await tx
      .update(deliveryOrders)
      .set({
        status: 'delivered',
        sentAt: order.sentAt ?? now,
        receivedBy: change.receivedBy,
        receivedDate: change.receivedDate,
        signedFileId: change.signedFileId,
        updatedAt: now,
      })
      .where(eq(deliveryOrders.id, id))
    if (order.status === 'draft') {
      await advanceProject(
        tx,
        project,
        'delivery',
        beforeDelivery,
        `Surat jalan ${order.number} dikirim`,
        actor,
      )
    }
  } else {
    if (order.status === 'cancelled') {
      throw new DomainError('invalid_state', 'Surat jalan ini sudah dibatalkan')
    }
    if (order.status === 'delivered') {
      throw new DomainError(
        'invalid_state',
        'Surat jalan yang sudah diterima tidak bisa dibatalkan',
      )
    }
    await tx
      .update(deliveryOrders)
      .set({
        status: 'cancelled',
        cancelledAt: now,
        cancelReason: change.reason ?? null,
        updatedAt: now,
      })
      .where(eq(deliveryOrders.id, id))
  }
  return getDeliveryOrder(tx, id)
}

/** Only a draft is deleted; one that left the workshop is cancelled so its number stays accounted for. */
export async function deleteDeliveryOrder(tx: Tx, id: string) {
  const order = await lockDeliveryOrder(tx, id)
  if (order.status !== 'draft') {
    throw new DomainError(
      'invalid_state',
      'Hanya draft yang bisa dihapus. Surat jalan yang sudah dikirim dibatalkan saja.',
    )
  }
  await tx.delete(deliveryOrders).where(eq(deliveryOrders.id, id))
}

export async function getDeliveryOrder(tx: Tx, id: string) {
  const [order] = await tx.select().from(deliveryOrders).where(eq(deliveryOrders.id, id))
  if (!order) throw new DomainError('not_found', 'Surat jalan tidak ditemukan')
  const project = await loadProject(tx, order.projectId)
  const items = await tx
    .select({
      id: deliveryOrderItems.id,
      quoteItemId: deliveryOrderItems.quoteItemId,
      description: deliveryOrderItems.description,
      qty: deliveryOrderItems.qty,
      unit: deliveryOrderItems.unit,
      notes: deliveryOrderItems.notes,
    })
    .from(deliveryOrderItems)
    .where(eq(deliveryOrderItems.deliveryOrderId, id))
    .orderBy(asc(deliveryOrderItems.position))
  const { customerSnapshot, createdBy: _createdBy, signedFileId, ...fields } = order
  return {
    ...fields,
    customer: customerSnapshot,
    project: projectSummary(project),
    items,
    signedFile: await fileSummary(tx, signedFileId),
    /** What's left to send on each quote line, not counting this surat jalan. */
    available: await deliveryProgress(tx, project, id),
  }
}
export type DeliveryOrderDetail = Awaited<ReturnType<typeof getDeliveryOrder>>

export async function listDeliveryOrders(tx: Tx, { project }: { project?: string } = {}) {
  const rows = await tx
    .select({
      id: deliveryOrders.id,
      number: deliveryOrders.number,
      status: deliveryOrders.status,
      date: deliveryOrders.date,
      customerName: sql<string>`${deliveryOrders.customerSnapshot}->>'name'`,
      shipTo: deliveryOrders.shipTo,
      vehicle: deliveryOrders.vehicle,
      receivedBy: deliveryOrders.receivedBy,
      receivedDate: deliveryOrders.receivedDate,
      project: { id: projects.id, number: projects.number, name: projects.name },
      itemCount: sql<number>`(select count(*)::int from ${deliveryOrderItems} where ${deliveryOrderItems.deliveryOrderId} = ${deliveryOrders.id})`,
    })
    .from(deliveryOrders)
    .innerJoin(projects, eq(projects.id, deliveryOrders.projectId))
    .where(project ? eq(deliveryOrders.projectId, project) : undefined)
    .orderBy(desc(deliveryOrders.date), desc(deliveryOrders.createdAt))
  return rows
}
export type DeliveryOrderList = Awaited<ReturnType<typeof listDeliveryOrders>>

// ── BAST ──

async function lockBast(tx: Tx, id: string) {
  const [row] = await tx.select().from(basts).where(eq(basts.id, id)).for('update')
  if (!row) throw new DomainError('not_found', 'BAST tidak ditemukan')
  return row
}

/**
 * A new BAST for a project. The parties come from the last BAST of the same
 * project when there is one, otherwise from the customer and company profile.
 */
export async function bastDefaults(tx: Tx, projectId: string) {
  const project = await loadProject(tx, projectId)
  assertProjectOpen(project)
  const settings = await getTenantSettings(tx)
  const [org] = await tx
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, project.tenantId))
  const [customer] = await tx
    .select({ name: customers.name, address: customers.address })
    .from(customers)
    .where(eq(customers.id, project.customerId))
  const quote = await quoteAttention(tx, project)
  const [previous] = await tx
    .select()
    .from(basts)
    .where(and(eq(basts.projectId, projectId), ne(basts.status, 'cancelled')))
    .orderBy(desc(basts.date), desc(basts.createdAt))
    .limit(1)

  const parties = previous
    ? {
        party1Name: previous.party1Name,
        party1Title: previous.party1Title ?? '',
        party1Company: previous.party1Company,
        party1Address: previous.party1Address,
        party2Name: previous.party2Name,
        party2Title: previous.party2Title ?? '',
        party2Company: previous.party2Company,
        party2Address: previous.party2Address,
      }
    : {
        party1Name: quote?.attention ?? '',
        party1Title: '',
        party1Company: customer?.name ?? '',
        party1Address: customer?.address ?? project.location ?? '',
        party2Name: settings.signerName,
        party2Title: settings.signerTitle,
        party2Company: org?.name ?? '',
        party2Address: settings.companyAddress,
      }
  return {
    context: {
      project: projectSummary(project),
      lastProgress: previous?.progress ?? null,
    },
    values: {
      projectId: project.id,
      date: todayIn(),
      scopeOfWork: previous?.scopeOfWork ?? quote?.subject ?? project.name,
      reference: previous?.reference ?? project.poNumber ?? '',
      progress: '100',
      location: previous?.location ?? settings.documentCity,
      ...parties,
      notes: '',
    },
  }
}

function bastColumns(data: BastData) {
  return {
    date: data.date,
    scopeOfWork: data.scopeOfWork,
    reference: data.reference ?? null,
    progress: data.progress,
    location: data.location,
    party1Name: data.party1Name,
    party1Title: data.party1Title ?? null,
    party1Company: data.party1Company,
    party1Address: data.party1Address,
    party2Name: data.party2Name,
    party2Title: data.party2Title ?? null,
    party2Company: data.party2Company,
    party2Address: data.party2Address,
    notes: data.notes ?? null,
  }
}

export async function createBast(tx: Tx, data: BastData, actor: Actor) {
  const project = await loadProject(tx, data.projectId)
  assertProjectOpen(project)
  const settings = await getTenantSettings(tx)
  const number = await allocateNumber(tx, {
    docType: 'bast',
    format: settings.bastNumberFormat,
    reset: settings.bastNumberReset,
    code: settings.documentCode,
    date: data.date,
    label: 'BAST',
    isTaken: async (candidate) => {
      const [taken] = await tx
        .select({ id: basts.id })
        .from(basts)
        .where(eq(basts.number, candidate))
        .limit(1)
      return Boolean(taken)
    },
  })
  const [row] = await tx
    .insert(basts)
    .values({
      ...bastColumns(data),
      number,
      projectId: project.id,
      customerId: project.customerId,
      createdBy: actor.userId,
    })
    .returning({ id: basts.id })
  if (!row) throw new Error('createBast: insert returned no row')
  return getBast(tx, row.id)
}

/** Only a draft changes; a signed BAST is cancelled and made again. */
export async function updateBast(tx: Tx, id: string, data: BastData) {
  const current = await lockBast(tx, id)
  if (current.status !== 'draft') {
    throw new DomainError(
      'invalid_state',
      current.status === 'signed'
        ? 'BAST yang sudah ditandatangani tidak bisa diubah. Batalkan lalu buat yang baru.'
        : 'BAST yang dibatalkan tidak bisa diubah',
    )
  }
  if (data.projectId !== current.projectId) {
    throw new DomainError('invalid_input', 'Proyek BAST tidak bisa diganti')
  }
  await tx
    .update(basts)
    .set({ ...bastColumns(data), updatedAt: new Date() })
    .where(eq(basts.id, id))
  return getBast(tx, id)
}

/** Invoices that still carry this BAST. */
async function liveInvoicesWith(tx: Tx, bastId: string) {
  return tx
    .select({ id: invoices.id, number: invoices.number, status: invoices.status })
    .from(invoices)
    .where(and(eq(invoices.bastId, bastId), ne(invoices.status, 'cancelled')))
    .orderBy(asc(invoices.issueDate))
}

const beforeCompletion: readonly ProjectStatus[] = ['preparation', 'fabrication', 'delivery']

export async function setBastStatus(tx: Tx, id: string, change: BastStatusChange, actor: Actor) {
  const bast = await lockBast(tx, id)
  const now = new Date()
  if (change.action === 'sign') {
    // Also used to add the signed scan later.
    if (bast.status === 'cancelled') {
      throw new DomainError('invalid_state', 'BAST ini sudah dibatalkan')
    }
    await assertFileKind(tx, change.signedFileId, 'signed_document')
    await tx
      .update(basts)
      .set({
        status: 'signed',
        signedAt: bast.signedAt ?? now,
        signedFileId: change.signedFileId,
        updatedAt: now,
      })
      .where(eq(basts.id, id))
    if (bast.status === 'draft' && bast.progress === 100) {
      const project = await loadProject(tx, bast.projectId)
      await advanceProject(
        tx,
        project,
        'completed',
        beforeCompletion,
        `BAST ${bast.number} (100%) ditandatangani`,
        actor,
      )
    }
  } else {
    if (bast.status === 'cancelled') {
      throw new DomainError('invalid_state', 'BAST ini sudah dibatalkan')
    }
    const [attached] = await liveInvoicesWith(tx, id)
    if (attached) {
      throw new DomainError(
        'invalid_state',
        `BAST ini dilampirkan di invoice ${attached.number}. Lepas dari invoice itu dulu.`,
      )
    }
    await tx
      .update(basts)
      .set({
        status: 'cancelled',
        cancelledAt: now,
        cancelReason: change.reason ?? null,
        updatedAt: now,
      })
      .where(eq(basts.id, id))
  }
  return getBast(tx, id)
}

export async function deleteBast(tx: Tx, id: string) {
  const bast = await lockBast(tx, id)
  if (bast.status !== 'draft') {
    throw new DomainError(
      'invalid_state',
      'Hanya draft yang bisa dihapus. BAST yang sudah ditandatangani dibatalkan saja.',
    )
  }
  await tx.delete(basts).where(eq(basts.id, id))
}

export async function getBast(tx: Tx, id: string) {
  const [bast] = await tx.select().from(basts).where(eq(basts.id, id))
  if (!bast) throw new DomainError('not_found', 'BAST tidak ditemukan')
  const project = await loadProject(tx, bast.projectId)
  const { createdBy: _createdBy, signedFileId, ...fields } = bast
  return {
    ...fields,
    project: projectSummary(project),
    signedFile: await fileSummary(tx, signedFileId),
    invoices: await liveInvoicesWith(tx, id),
  }
}
export type BastDetail = Awaited<ReturnType<typeof getBast>>

export async function listBasts(
  tx: Tx,
  { project, status }: { project?: string; status?: BastStatus } = {},
) {
  return tx
    .select({
      id: basts.id,
      number: basts.number,
      status: basts.status,
      date: basts.date,
      progress: basts.progress,
      scopeOfWork: basts.scopeOfWork,
      customerName: basts.party1Company,
      project: { id: projects.id, number: projects.number, name: projects.name },
    })
    .from(basts)
    .innerJoin(projects, eq(projects.id, basts.projectId))
    .where(
      and(
        project ? eq(basts.projectId, project) : undefined,
        status ? eq(basts.status, status) : undefined,
      ),
    )
    .orderBy(desc(basts.date), desc(basts.createdAt))
}
export type BastList = Awaited<ReturnType<typeof listBasts>>

/** Everything handed over on a project: per-line delivery progress, surat jalan and BAST. */
export async function projectHandovers(tx: Tx, projectId: string) {
  const project = await loadProject(tx, projectId)
  return {
    progress: await deliveryProgress(tx, project),
    deliveries: await listDeliveryOrders(tx, { project: projectId }),
    basts: await listBasts(tx, { project: projectId }),
  }
}

/** Signed BASTs of projects, for picking one to attach to an invoice. */
export async function signedBasts(tx: Tx, projectIds: string[]) {
  if (projectIds.length === 0) return []
  return tx
    .select({
      id: basts.id,
      number: basts.number,
      date: basts.date,
      progress: basts.progress,
      projectId: basts.projectId,
    })
    .from(basts)
    .where(and(inArray(basts.projectId, projectIds), eq(basts.status, 'signed')))
    .orderBy(desc(basts.date), desc(basts.createdAt))
}
