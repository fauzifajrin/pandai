// Assets and equipment (PRD Fase 3 "Aset & alat"): mesin las, genset, vehicles,
// property. Where each one is (the workshop or out at a project), the km or
// hour meter, recurring services and renewals with their next due, and the
// service history with what it cost, optionally paid from the cash book.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, asc, desc, eq, isNotNull, ne, or, sql } from 'drizzle-orm'
import {
  type AssetMeterUnit,
  type Due,
  type DueInput,
  type DueState,
  describeDue,
  nextDueAfter,
  scheduleDue,
  worstDue,
} from './asset-meta'
import { createCashTransaction, deleteCashTransaction } from './cash'
import { DomainError } from './errors'
import { assertFileKind } from './files'
import { notify } from './notifications'
import { todayIn } from './numbering'
import { addMonths } from './plans'
import type {
  AssetData,
  AssetMeterData,
  AssetMoveData,
  AssetScheduleData,
  AssetServiceData,
} from './schemas'
import { usableVendor } from './vendors'

const { assetMoves, assetSchedules, assetServices, assets, projects, user, vendors } = schema

type Actor = { userId: string }
/** Purchase prices and service costs are for people who see the money. */
type View = { showValue: boolean; today?: string }

const notFound = () => new DomainError('not_found', 'Aset tidak ditemukan')

const scheduleColumns = {
  id: assetSchedules.id,
  assetId: assetSchedules.assetId,
  name: assetSchedules.name,
  intervalMonths: assetSchedules.intervalMonths,
  intervalMeter: assetSchedules.intervalMeter,
  nextDueOn: assetSchedules.nextDueOn,
  nextDueMeter: assetSchedules.nextDueMeter,
  notes: assetSchedules.notes,
}

const withDue = <S extends DueInput>(
  s: S,
  asset: { meterReading: string | null; meterUnit: AssetMeterUnit | null },
  today: string,
) => {
  const due = scheduleDue(s, asset.meterReading, today)
  return { ...s, due, dueText: describeDue(due, asset.meterUnit) }
}

/** Retired assets need no service. */
const effectiveDue = (status: string, due: Due): DueState =>
  status === 'retired' ? 'none' : due.state

export async function listAssets(tx: Tx, { showValue, today = todayIn() }: View) {
  const rows = await tx
    .select({
      id: assets.id,
      code: assets.code,
      name: assets.name,
      category: assets.category,
      brand: assets.brand,
      plateNumber: assets.plateNumber,
      status: assets.status,
      location: assets.location,
      meterUnit: assets.meterUnit,
      meterReading: assets.meterReading,
      purchasePrice: assets.purchasePrice,
      photoFileId: assets.photoFileId,
      project: { id: projects.id, number: projects.number, name: projects.name },
    })
    .from(assets)
    .leftJoin(projects, eq(projects.id, assets.projectId))
    .orderBy(asc(assets.name))
  const schedules = await tx.select(scheduleColumns).from(assetSchedules)

  const items = rows.map((row) => {
    const own = schedules
      .filter((s) => s.assetId === row.id)
      .map((s) => withDue(s, row, today))
      .filter((s) => effectiveDue(row.status, s.due) !== 'none')
      .sort((a, b) => dueOrder(a.due) - dueOrder(b.due))
    const next = own[0]
    return {
      ...row,
      purchasePrice: showValue ? row.purchasePrice : null,
      project: row.project?.id ? row.project : null,
      due: next
        ? { state: next.due.state, schedule: next.name, text: next.dueText }
        : { state: 'none' as DueState, schedule: null, text: '' },
    }
  })
  return {
    rows: items,
    /** Assets with a service due now or soon. */
    due: items.filter((i) => i.due.state === 'overdue' || i.due.state === 'soon').length,
    value: showValue
      ? items
          .filter((i) => i.status !== 'retired' && i.purchasePrice)
          .reduce((sum, i) => sum + Number(i.purchasePrice), 0)
          .toFixed(2)
      : null,
  }
}

/** Most pressing first: by state, then by how close it is. */
function dueOrder(due: Due) {
  const rank = { overdue: 0, soon: 1, ok: 2, none: 3 }[due.state]
  const closeness = Math.min(due.days ?? Number.POSITIVE_INFINITY, 1e9)
  return rank * 1e10 + closeness
}

export async function getAsset(tx: Tx, id: string, { showValue, today = todayIn() }: View) {
  const [asset] = await tx
    .select({
      asset: assets,
      project: { id: projects.id, number: projects.number, name: projects.name },
    })
    .from(assets)
    .leftJoin(projects, eq(projects.id, assets.projectId))
    .where(eq(assets.id, id))
  if (!asset) throw notFound()
  const a = asset.asset

  const lastDone = tx
    .select({
      scheduleId: assetServices.scheduleId,
      lastDoneOn: sql<string>`max(${assetServices.date})::text`.as('last_done_on'),
    })
    .from(assetServices)
    .where(isNotNull(assetServices.scheduleId))
    .groupBy(assetServices.scheduleId)
    .as('last_done')
  const schedules = (
    await tx
      .select({ ...scheduleColumns, lastDoneOn: lastDone.lastDoneOn })
      .from(assetSchedules)
      .leftJoin(lastDone, eq(lastDone.scheduleId, assetSchedules.id))
      .where(eq(assetSchedules.assetId, id))
      .orderBy(asc(assetSchedules.createdAt))
  ).map((s) => {
    const row = withDue(s, a, today)
    return { ...row, due: { ...row.due, state: effectiveDue(a.status, row.due) } }
  })

  const services = await tx
    .select({
      id: assetServices.id,
      date: assetServices.date,
      title: assetServices.title,
      meterReading: assetServices.meterReading,
      cost: assetServices.cost,
      notes: assetServices.notes,
      schedule: { id: assetSchedules.id, name: assetSchedules.name },
      vendor: { id: vendors.id, name: vendors.name },
      cashTransactionId: assetServices.cashTransactionId,
      createdByName: user.name,
      createdAt: assetServices.createdAt,
    })
    .from(assetServices)
    .leftJoin(assetSchedules, eq(assetSchedules.id, assetServices.scheduleId))
    .leftJoin(vendors, eq(vendors.id, assetServices.vendorId))
    .leftJoin(user, eq(user.id, assetServices.createdBy))
    .where(eq(assetServices.assetId, id))
    .orderBy(desc(assetServices.date), desc(assetServices.createdAt))

  const moves = await tx
    .select({
      id: assetMoves.id,
      date: assetMoves.date,
      location: assetMoves.location,
      notes: assetMoves.notes,
      project: { id: projects.id, number: projects.number, name: projects.name },
      createdByName: user.name,
      createdAt: assetMoves.createdAt,
    })
    .from(assetMoves)
    .leftJoin(projects, eq(projects.id, assetMoves.projectId))
    .leftJoin(user, eq(user.id, assetMoves.createdBy))
    .where(eq(assetMoves.assetId, id))
    .orderBy(desc(assetMoves.date), desc(assetMoves.createdAt))

  const year = today.slice(0, 4)
  const cost = (list: typeof services) =>
    list.reduce((sum, s) => sum + Number(s.cost ?? 0), 0).toFixed(2)
  return {
    id: a.id,
    code: a.code,
    name: a.name,
    category: a.category,
    brand: a.brand,
    serialNumber: a.serialNumber,
    plateNumber: a.plateNumber,
    status: a.status,
    purchasedOn: a.purchasedOn,
    purchasePrice: showValue ? a.purchasePrice : null,
    meterUnit: a.meterUnit,
    meterReading: a.meterReading,
    meterReadOn: a.meterReadOn,
    location: a.location,
    project: asset.project?.id ? asset.project : null,
    photoFileId: a.photoFileId,
    notes: a.notes,
    due: worstDue(schedules.map((s) => s.due.state)),
    schedules,
    services: services.map((s) => ({
      ...s,
      cost: showValue ? s.cost : null,
      schedule: s.schedule?.id ? s.schedule : null,
      vendor: s.vendor?.id ? s.vendor : null,
      paidFromCash: s.cashTransactionId !== null,
      cashTransactionId: showValue ? s.cashTransactionId : null,
    })),
    moves: moves.map((m) => ({ ...m, project: m.project?.id ? m.project : null })),
    serviceCost: showValue
      ? { total: cost(services), thisYear: cost(services.filter((s) => s.date.startsWith(year))) }
      : null,
  }
}

async function assertCodeFree(tx: Tx, code: string | null | undefined, unlessId?: string) {
  if (!code) return
  const [taken] = await tx
    .select({ name: assets.name })
    .from(assets)
    .where(
      and(
        sql`lower(${assets.code}) = lower(${code})`,
        unlessId ? ne(assets.id, unlessId) : undefined,
      ),
    )
  if (taken) {
    throw new DomainError('invalid_input', `Kode ${code} sudah dipakai ${taken.name}`)
  }
}

/** Without a meter there's nothing to read. */
const meterFields = (data: AssetData) =>
  data.meterUnit
    ? { meterUnit: data.meterUnit, meterReading: data.meterReading }
    : { meterUnit: null, meterReading: null }

export async function createAsset(tx: Tx, data: AssetData, actor: Actor, today = todayIn()) {
  await assertCodeFree(tx, data.code)
  await assertFileKind(tx, data.photoFileId, 'attachment')
  const meter = meterFields(data)
  const [row] = await tx
    .insert(assets)
    .values({
      ...data,
      ...meter,
      meterReadOn: meter.meterReading !== null ? today : null,
      createdBy: actor.userId,
    })
    .returning({ id: assets.id })
  if (!row) throw new Error('createAsset: insert returned no row')
  return row
}

async function lockAsset(tx: Tx, id: string) {
  const [row] = await tx.select().from(assets).where(eq(assets.id, id)).for('update')
  if (!row) throw notFound()
  return row
}

/** `keepPrice`: the editor can't see the purchase price, so it stays as it is. */
export async function updateAsset(
  tx: Tx,
  id: string,
  data: AssetData,
  { keepPrice = false, today = todayIn() }: { keepPrice?: boolean; today?: string } = {},
) {
  const current = await lockAsset(tx, id)
  await assertCodeFree(tx, data.code, id)
  if (data.photoFileId !== current.photoFileId) {
    await assertFileKind(tx, data.photoFileId, 'attachment')
  }
  const meter = meterFields(data)
  const readingChanged =
    meter.meterReading !== null &&
    (current.meterReading === null || Number(current.meterReading) !== Number(meter.meterReading))
  await tx
    .update(assets)
    .set({
      ...data,
      ...meter,
      purchasePrice: keepPrice ? current.purchasePrice : data.purchasePrice,
      meterReadOn:
        meter.meterReading === null ? null : readingChanged ? today : current.meterReadOn,
    })
    .where(eq(assets.id, id))
}

/** Deletes an asset with its schedules, services and moves. Cash entries for its services stay. */
export async function deleteAsset(tx: Tx, id: string) {
  const [row] = await tx.delete(assets).where(eq(assets.id, id)).returning({ id: assets.id })
  if (!row) throw notFound()
}

// ── Where it is ──

export async function moveAsset(tx: Tx, id: string, data: AssetMoveData, actor: Actor) {
  const asset = await lockAsset(tx, id)
  if (asset.status === 'retired') {
    throw new DomainError('invalid_state', `${asset.name} sudah tidak dipakai lagi`)
  }
  if (data.projectId) {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, data.projectId))
    if (!project) throw new DomainError('invalid_input', 'Proyek tidak ditemukan')
    if (data.projectId === asset.projectId) {
      throw new DomainError('invalid_state', `${asset.name} sudah di proyek ini`)
    }
  } else if (!asset.projectId && !data.location) {
    throw new DomainError('invalid_input', 'Pilih proyek atau isi lokasi tujuan')
  }
  const location = data.projectId ? null : (data.location ?? asset.location)
  await tx.insert(assetMoves).values({
    assetId: id,
    date: data.date,
    projectId: data.projectId,
    location,
    previousLocation: asset.location,
    notes: data.notes,
    createdBy: actor.userId,
  })
  await tx
    .update(assets)
    .set(
      data.projectId
        ? { projectId: data.projectId }
        : { projectId: null, location: location ?? asset.location },
    )
    .where(eq(assets.id, id))
}

/** Undoes the latest move; the asset goes back to where the move before it left it. */
export async function undoAssetMove(tx: Tx, id: string, moveId: string) {
  const asset = await lockAsset(tx, id)
  const history = await tx
    .select()
    .from(assetMoves)
    .where(eq(assetMoves.assetId, id))
    .orderBy(desc(assetMoves.date), desc(assetMoves.createdAt))
    .limit(2)
  if (history[0]?.id !== moveId) {
    throw new DomainError('invalid_state', 'Hanya perpindahan terakhir yang bisa dibatalkan')
  }
  await tx.delete(assetMoves).where(eq(assetMoves.id, moveId))
  const undone = history[0]
  const before = history[1]
  // The location it had before the move; older moves didn't record it.
  const location =
    undone?.previousLocation ??
    (before?.projectId ? asset.location : (before?.location ?? asset.location))
  await tx
    .update(assets)
    .set(
      before?.projectId ? { projectId: before.projectId, location } : { projectId: null, location },
    )
    .where(eq(assets.id, id))
}

export async function recordAssetMeter(tx: Tx, id: string, data: AssetMeterData) {
  const asset = await lockAsset(tx, id)
  if (!asset.meterUnit) {
    throw new DomainError('invalid_state', `${asset.name} tidak memakai km atau jam kerja`)
  }
  await tx
    .update(assets)
    .set({ meterReading: data.reading, meterReadOn: data.date })
    .where(eq(assets.id, id))
}

/** Assets out at a project now, for the project page. */
export async function projectAssets(tx: Tx, projectId: string) {
  const since = tx
    .select({
      assetId: assetMoves.assetId,
      since: sql<string>`max(${assetMoves.date})::text`.as('since'),
    })
    .from(assetMoves)
    .where(eq(assetMoves.projectId, projectId))
    .groupBy(assetMoves.assetId)
    .as('since')
  return tx
    .select({
      id: assets.id,
      code: assets.code,
      name: assets.name,
      category: assets.category,
      status: assets.status,
      since: since.since,
    })
    .from(assets)
    .leftJoin(since, eq(since.assetId, assets.id))
    .where(eq(assets.projectId, projectId))
    .orderBy(asc(assets.name))
}

// ── Schedules ──

async function scheduleOf(tx: Tx, assetId: string, scheduleId: string) {
  const [row] = await tx
    .select()
    .from(assetSchedules)
    .where(and(eq(assetSchedules.id, scheduleId), eq(assetSchedules.assetId, assetId)))
  if (!row) throw new DomainError('not_found', 'Jadwal tidak ditemukan')
  return row
}

/** A due left empty is counted from today and the latest reading. */
function scheduleValues(
  data: AssetScheduleData,
  asset: { meterReading: string | null; meterUnit: string | null },
  today: string,
) {
  const intervalMeter = asset.meterUnit ? data.intervalMeter : null
  return {
    name: data.name,
    notes: data.notes,
    intervalMonths: data.intervalMonths,
    intervalMeter,
    nextDueOn:
      data.nextDueOn ?? (data.intervalMonths ? addMonths(today, data.intervalMonths) : null),
    nextDueMeter: asset.meterUnit
      ? (data.nextDueMeter ??
        (intervalMeter && asset.meterReading !== null
          ? String(Number(asset.meterReading) + Number(intervalMeter))
          : null))
      : null,
  }
}

export async function createAssetSchedule(
  tx: Tx,
  assetId: string,
  data: AssetScheduleData,
  today = todayIn(),
) {
  const asset = await lockAsset(tx, assetId)
  await tx.insert(assetSchedules).values({ assetId, ...scheduleValues(data, asset, today) })
}

export async function updateAssetSchedule(
  tx: Tx,
  assetId: string,
  scheduleId: string,
  data: AssetScheduleData,
  today = todayIn(),
) {
  const asset = await lockAsset(tx, assetId)
  const current = await scheduleOf(tx, assetId, scheduleId)
  const values = scheduleValues(data, asset, today)
  const dueMoved =
    values.nextDueOn !== current.nextDueOn ||
    Number(values.nextDueMeter ?? -1) !== Number(current.nextDueMeter ?? -1)
  await tx
    .update(assetSchedules)
    .set({ ...values, ...(dueMoved ? { remindedStage: null } : {}) })
    .where(eq(assetSchedules.id, scheduleId))
}

export async function deleteAssetSchedule(tx: Tx, assetId: string, scheduleId: string) {
  await scheduleOf(tx, assetId, scheduleId)
  await tx.delete(assetSchedules).where(eq(assetSchedules.id, scheduleId))
}

// ── Service history ──

export async function recordAssetService(
  tx: Tx,
  assetId: string,
  data: AssetServiceData,
  actor: Actor,
) {
  const asset = await lockAsset(tx, assetId)
  const schedule = data.scheduleId ? await scheduleOf(tx, assetId, data.scheduleId) : null
  await usableVendor(tx, data.vendorId)
  if (data.meterReading !== null && !asset.meterUnit) {
    throw new DomainError('invalid_input', `${asset.name} tidak memakai km atau jam kerja`)
  }

  let cashTransactionId: string | null = null
  if (data.pay && data.cost) {
    const cash = await createCashTransaction(
      tx,
      {
        direction: 'out',
        accountId: data.pay.accountId,
        categoryId: data.pay.categoryId,
        date: data.date,
        amount: data.cost,
        description: `${data.title} · ${asset.name}`.slice(0, 300),
        projectId: null,
        costType: null,
        receiptFileId: null,
        vendorId: data.vendorId,
      },
      actor,
    )
    cashTransactionId = cash.id
  }

  await tx.insert(assetServices).values({
    assetId,
    scheduleId: data.scheduleId,
    date: data.date,
    title: data.title,
    meterReading: data.meterReading,
    cost: data.cost,
    vendorId: data.vendorId,
    cashTransactionId,
    notes: data.notes,
    createdBy: actor.userId,
  })

  const newerReading =
    data.meterReading !== null && (!asset.meterReadOn || data.date >= asset.meterReadOn)
  const assetChanges = {
    ...(newerReading ? { meterReading: data.meterReading, meterReadOn: data.date } : {}),
    ...(data.status ? { status: data.status } : {}),
  }
  if (Object.keys(assetChanges).length > 0) {
    await tx.update(assets).set(assetChanges).where(eq(assets.id, assetId))
  }

  if (schedule) {
    const next = nextDueAfter(schedule, data.date, data.meterReading ?? asset.meterReading)
    await tx
      .update(assetSchedules)
      .set({
        nextDueOn: data.nextDueOn !== undefined ? data.nextDueOn : next.nextDueOn,
        nextDueMeter: asset.meterUnit
          ? data.nextDueMeter !== undefined
            ? data.nextDueMeter
            : next.nextDueMeter
          : null,
        remindedStage: null,
      })
      .where(eq(assetSchedules.id, schedule.id))
  }
}

/**
 * Deletes a service record, and the cash entry made with it. Who can't edit
 * the cash book can't remove one that was paid from it.
 */
export async function deleteAssetService(
  tx: Tx,
  assetId: string,
  serviceId: string,
  { canEditCash }: { canEditCash: boolean },
) {
  const [row] = await tx
    .select({ id: assetServices.id, cashTransactionId: assetServices.cashTransactionId })
    .from(assetServices)
    .where(and(eq(assetServices.id, serviceId), eq(assetServices.assetId, assetId)))
  if (!row) throw new DomainError('not_found', 'Catatan servis tidak ditemukan')
  if (row.cashTransactionId && !canEditCash) {
    throw new DomainError(
      'forbidden',
      'Servis ini sudah tercatat di kas. Minta bagian keuangan untuk menghapusnya.',
    )
  }
  await tx.delete(assetServices).where(eq(assetServices.id, serviceId))
  if (row.cashTransactionId) await deleteCashTransaction(tx, row.cashTransactionId)
}

// ── Reminders ──

const stageRank = { none: 0, soon: 1, overdue: 2 } as const

/**
 * Daily: one bell notification listing schedules that just came up (within
 * two weeks, or 10% of the meter interval) or just came due. Each schedule
 * is announced once per stage until its due moves on.
 */
export async function createAssetReminders(tx: Tx, today = todayIn()) {
  const rows = await tx
    .select({
      id: assetSchedules.id,
      name: assetSchedules.name,
      nextDueOn: assetSchedules.nextDueOn,
      nextDueMeter: assetSchedules.nextDueMeter,
      intervalMeter: assetSchedules.intervalMeter,
      remindedStage: assetSchedules.remindedStage,
      assetId: assets.id,
      assetName: assets.name,
      meterReading: assets.meterReading,
      meterUnit: assets.meterUnit,
    })
    .from(assetSchedules)
    .innerJoin(assets, eq(assets.id, assetSchedules.assetId))
    .where(
      and(
        ne(assets.status, 'retired'),
        or(isNotNull(assetSchedules.nextDueOn), isNotNull(assetSchedules.nextDueMeter)),
      ),
    )
  const fresh = rows
    .map((r) => ({ ...r, due: scheduleDue(r, r.meterReading, today) }))
    .filter(
      (r): r is typeof r & { due: Due & { state: 'soon' | 'overdue' } } =>
        (r.due.state === 'soon' || r.due.state === 'overdue') &&
        stageRank[r.due.state] > stageRank[(r.remindedStage ?? 'none') as keyof typeof stageRank],
    )
    .sort((a, b) => dueOrder(a.due) - dueOrder(b.due))
  if (fresh.length === 0) return null

  for (const r of fresh) {
    await tx
      .update(assetSchedules)
      .set({ remindedStage: r.due.state })
      .where(eq(assetSchedules.id, r.id))
  }
  const line = (r: (typeof fresh)[number]) =>
    `${r.assetName}: ${r.name} (${describeDue(r.due, r.meterUnit)})`
  const one = fresh.length === 1 ? fresh[0] : undefined
  const assetIds = new Set(fresh.map((r) => r.assetId))
  const overdue = fresh.filter((r) => r.due.state === 'overdue').length
  await notify(tx, {
    kind: 'asset_service_due',
    title: one
      ? `${one.assetName}: ${one.name} ${one.due.state === 'overdue' ? 'sudah waktunya' : 'segera'}`
      : `${fresh.length} jadwal servis alat ${overdue > 0 ? 'perlu dikerjakan' : 'segera tiba'}`,
    body: one
      ? describeDue(one.due, one.meterUnit)
      : [
          ...fresh.slice(0, 3).map(line),
          ...(fresh.length > 3 ? [`dan ${fresh.length - 3} lainnya`] : []),
        ].join(' · '),
    assetId: assetIds.size === 1 ? fresh[0]?.assetId : null,
  })
  return { count: fresh.length }
}
