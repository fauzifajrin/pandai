import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, count, desc, eq, inArray, max, sql } from 'drizzle-orm'
import { budgetByCostType, type CostLine, calculateEstimate } from './costing'
import { DomainError } from './errors'
import { builtinMaterials, starterTemplates } from './material-catalog'
import { quoteNumber, todayIn } from './numbering'
import { createQuote, quoteDefaults } from './quotes'
import {
  type EstimateCreateData,
  type EstimateData,
  type EstimateLineData,
  type MaterialData,
  type MaterialPricesData,
  quoteInput,
} from './schemas'
import { allocateNumber } from './settings'

const {
  customers,
  estimateLines,
  estimateTemplates,
  estimateVersions,
  estimates,
  materials,
  offcuts,
  projects,
  purchaseOrderItems,
  quotes,
  stockItems,
} = schema

type Actor = { userId: string }
type TemplateLine = (typeof estimateTemplates.$inferSelect)['lines'][number]

/** Where a new estimate starts when it isn't made from a template. */
const blankSettings = { overheadPercent: '10', markupPercent: '20', roundingStep: 0 }

// ── Catalog ──

/**
 * Gives a tenant the built-in catalog and the starter templates the first
 * time costing is opened. Inserts skip what another request just added.
 */
export async function ensureCostingSetup(tx: Tx) {
  const [any] = await tx.select({ id: materials.id }).from(materials).limit(1)
  if (any) return
  await tx.insert(materials).values(builtinMaterials).onConflictDoNothing()
  const seeded = await tx
    .select({ id: materials.id, code: materials.code })
    .from(materials)
    .where(sql`${materials.code} is not null`)
  const idByCode = new Map(seeded.map((m) => [m.code, m.id]))
  await tx
    .insert(estimateTemplates)
    .values(
      starterTemplates.map(({ lines, ...template }) => ({
        ...template,
        lines: lines.map(
          (l): TemplateLine => ({
            section: l.section,
            materialId: (l.material && idByCode.get(l.material)) || null,
            description: l.description,
            basis: l.basis,
            length: l.length ?? null,
            width: l.width ?? null,
            qty: l.qty,
            unit: l.unit,
            unitPrice: '0',
            wastePercent: l.wastePercent ?? '0',
          }),
        ),
      })),
    )
    .onConflictDoNothing()
}

const materialColumns = {
  id: materials.id,
  code: materials.code,
  category: materials.category,
  name: materials.name,
  spec: materials.spec,
  form: materials.form,
  weightPerUnit: materials.weightPerUnit,
  stockLength: materials.stockLength,
  sheetWidth: materials.sheetWidth,
  sheetLength: materials.sheetLength,
  unit: materials.unit,
  priceBasis: materials.priceBasis,
  price: materials.price,
  active: materials.active,
  updatedAt: materials.updatedAt,
}

/** The catalog with how many estimate lines use each item, smallest profile first. */
export async function listMaterials(tx: Tx) {
  await ensureCostingSetup(tx)
  const usage = tx
    .select({ materialId: estimateLines.materialId, uses: count().as('uses') })
    .from(estimateLines)
    .groupBy(estimateLines.materialId)
    .as('usage')
  return tx
    .select({ ...materialColumns, uses: sql<number>`coalesce(${usage.uses}, 0)::int` })
    .from(materials)
    .leftJoin(usage, eq(usage.materialId, materials.id))
    .orderBy(
      asc(materials.category),
      sql`${materials.weightPerUnit} asc nulls last`,
      asc(materials.name),
    )
}

export async function getMaterial(tx: Tx, id: string) {
  const [row] = await tx.select(materialColumns).from(materials).where(eq(materials.id, id))
  if (!row) throw new DomainError('not_found', 'Material tidak ditemukan')
  return row
}

export async function createMaterial(tx: Tx, data: MaterialData) {
  const [row] = await tx.insert(materials).values(data).returning({ id: materials.id })
  if (!row) throw new Error('createMaterial: insert returned no row')
  return getMaterial(tx, row.id)
}

export async function updateMaterial(tx: Tx, id: string, data: MaterialData) {
  const [row] = await tx
    .update(materials)
    .set(data)
    .where(eq(materials.id, id))
    .returning({ id: materials.id })
  if (!row) throw new DomainError('not_found', 'Material tidak ditemukan')
  return getMaterial(tx, id)
}

/** Sets many prices at once, as typed in the catalog table. */
export async function updateMaterialPrices(tx: Tx, { prices }: MaterialPricesData) {
  let updated = 0
  for (const { id, price } of prices) {
    const rows = await tx
      .update(materials)
      .set({ price })
      .where(eq(materials.id, id))
      .returning({ id: materials.id })
    updated += rows.length
  }
  return { updated }
}

/** Only an unused item can be deleted; one in use is deactivated instead. */
export async function deleteMaterial(tx: Tx, id: string) {
  const [used] = await tx
    .select({ id: estimateLines.id })
    .from(estimateLines)
    .where(eq(estimateLines.materialId, id))
    .limit(1)
  if (used) {
    throw new DomainError(
      'invalid_state',
      'Material sudah dipakai di estimasi. Nonaktifkan saja supaya tidak muncul di pilihan.',
    )
  }
  const [ordered] = await tx
    .select({ id: purchaseOrderItems.id })
    .from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.materialId, id))
    .limit(1)
  if (ordered) {
    throw new DomainError(
      'invalid_state',
      'Material sudah dipakai di PO. Nonaktifkan saja supaya tidak muncul di pilihan.',
    )
  }
  // Stock and offcuts keep their own name; they only lose the catalog link.
  await tx.update(stockItems).set({ materialId: null }).where(eq(stockItems.materialId, id))
  await tx.update(offcuts).set({ materialId: null }).where(eq(offcuts.materialId, id))
  const [row] = await tx
    .delete(materials)
    .where(eq(materials.id, id))
    .returning({ id: materials.id })
  if (!row) throw new DomainError('not_found', 'Material tidak ditemukan')
  return row
}

// ── Lines and totals ──

type LineRow = Omit<typeof estimateLines.$inferInsert, 'tenantId' | 'versionId'>

/**
 * Checks the lines against their materials, copies each material's sizes onto
 * its line, and works out the amounts and totals.
 */
async function priceLines(
  tx: Tx,
  lines: EstimateLineData[],
  settings: { overheadPercent: string; markupPercent: string; roundingStep: number },
) {
  const ids = [...new Set(lines.flatMap((l) => (l.materialId ? [l.materialId] : [])))]
  const found = ids.length
    ? await tx.select().from(materials).where(inArray(materials.id, ids))
    : []
  const byId = new Map(found.map((m) => [m.id, m]))

  const costLines = lines.map((line, i): CostLine & EstimateLineData => {
    const label = `Baris ${i + 1} (${line.description})`
    const material = line.materialId ? byId.get(line.materialId) : undefined
    if (line.materialId && !material) {
      throw new DomainError('invalid_input', `${label}: material tidak ditemukan`)
    }
    const form = material?.form ?? 'unit'
    const cut = line.basis === 'kg' || line.basis === 'stock'
    if (cut && form === 'unit') {
      throw new DomainError('invalid_input', `${label}: ${material?.name} dihitung per satuan`)
    }
    if (cut && !line.length) {
      throw new DomainError('invalid_input', `${label}: isi panjang per potong`)
    }
    if (cut && form === 'sheet' && !line.width) {
      throw new DomainError('invalid_input', `${label}: isi lebar per potong`)
    }
    return {
      ...line,
      form,
      weightPerUnit: material?.weightPerUnit ?? null,
      stockLength: material?.stockLength ?? null,
      sheetWidth: material?.sheetWidth ?? null,
      sheetLength: material?.sheetLength ?? null,
      length: cut ? line.length : null,
      width: cut && form === 'sheet' ? line.width : null,
      // A percent line has no price of its own; a per-kg line no qty.
      unitPrice: line.basis === 'percent' ? '0' : line.unitPrice,
      wastePercent: line.basis === 'percent' || line.basis === 'per_kg' ? '0' : line.wastePercent,
    }
  })

  const result = calculateEstimate(costLines, settings)
  const rows = costLines.map((line, i): LineRow => {
    const r = result.lines[i] ?? { weight: '0', stockCount: null, amount: '0' }
    return {
      section: line.section,
      position: i + 1,
      materialId: line.materialId,
      description: line.description,
      basis: line.basis,
      form: line.form,
      weightPerUnit: line.weightPerUnit as string | null,
      stockLength: line.stockLength as string | null,
      sheetWidth: line.sheetWidth as string | null,
      sheetLength: line.sheetLength as string | null,
      length: line.length,
      width: line.width,
      qty: line.basis === 'per_kg' ? result.totals.totalWeight : line.qty,
      unit: line.basis === 'per_kg' ? 'kg' : line.basis === 'percent' ? '%' : line.unit,
      unitPrice: line.unitPrice,
      wastePercent: line.wastePercent,
      weight: r.weight,
      stockCount: r.stockCount,
      amount: r.amount,
    }
  })
  const { margin: _margin, marginPercent: _marginPercent, ...totals } = result.totals
  return { rows, totals }
}

async function writeVersion(
  tx: Tx,
  versionId: string,
  data: Pick<
    EstimateData,
    'overheadPercent' | 'markupPercent' | 'roundingStep' | 'notes' | 'lines'
  >,
) {
  const { rows, totals } = await priceLines(tx, data.lines, data)
  await tx.delete(estimateLines).where(eq(estimateLines.versionId, versionId))
  if (rows.length) await tx.insert(estimateLines).values(rows.map((r) => ({ ...r, versionId })))
  await tx
    .update(estimateVersions)
    .set({
      overheadPercent: data.overheadPercent,
      markupPercent: data.markupPercent,
      roundingStep: data.roundingStep,
      notes: data.notes ?? null,
      ...totals,
    })
    .where(eq(estimateVersions.id, versionId))
}

/** Template lines as version input, with today's catalog prices for materials. */
async function templateLines(tx: Tx, lines: TemplateLine[]): Promise<EstimateLineData[]> {
  const ids = [...new Set(lines.flatMap((l) => (l.materialId ? [l.materialId] : [])))]
  const found = ids.length
    ? await tx
        .select({ id: materials.id, price: materials.price, form: materials.form })
        .from(materials)
        .where(inArray(materials.id, ids))
    : []
  const byId = new Map(found.map((m) => [m.id, m]))
  return lines.flatMap((l): EstimateLineData[] => {
    const material = l.materialId ? byId.get(l.materialId) : undefined
    const basis = l.basis as EstimateLineData['basis']
    // A deleted material leaves a line that can't be priced by weight or stock.
    if (!material && (basis === 'kg' || basis === 'stock')) return []
    return [
      {
        section: l.section as EstimateLineData['section'],
        materialId: material ? l.materialId : null,
        description: l.description,
        basis,
        length: l.length,
        width: material?.form === 'sheet' ? l.width : null,
        qty: l.qty,
        unit: l.unit,
        unitPrice: material ? material.price : l.unitPrice,
        wastePercent: l.wastePercent,
      },
    ]
  })
}

// ── Estimates ──

async function assertCustomer(tx: Tx, customerId: string | null) {
  if (!customerId) return
  const [row] = await tx
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId))
  if (!row) throw new DomainError('invalid_input', 'Customer tidak ditemukan')
}

async function allocateEstimateNumber(tx: Tx, date: string) {
  return allocateNumber(tx, {
    docType: 'estimate',
    format: 'EST-{YYYY}-{###}',
    reset: 'yearly',
    code: '',
    date,
    label: 'estimasi',
    isTaken: async (candidate) => {
      const [taken] = await tx
        .select({ id: estimates.id })
        .from(estimates)
        .where(eq(estimates.number, candidate))
        .limit(1)
      return Boolean(taken)
    },
  })
}

export async function createEstimate(tx: Tx, data: EstimateCreateData, actor: Actor) {
  await ensureCostingSetup(tx)
  await assertCustomer(tx, data.customerId)
  let version: Parameters<typeof writeVersion>[2] = { ...blankSettings, notes: null, lines: [] }
  if (data.templateId) {
    const [template] = await tx
      .select()
      .from(estimateTemplates)
      .where(eq(estimateTemplates.id, data.templateId))
    if (!template) throw new DomainError('invalid_input', 'Template tidak ditemukan')
    version = {
      overheadPercent: template.overheadPercent,
      markupPercent: template.markupPercent,
      roundingStep: template.roundingStep,
      notes: null,
      lines: await templateLines(tx, template.lines),
    }
  }
  const number = await allocateEstimateNumber(tx, todayIn())
  const [estimate] = await tx
    .insert(estimates)
    .values({
      number,
      name: data.name,
      kind: data.kind,
      customerId: data.customerId,
      createdBy: actor.userId,
    })
    .returning({ id: estimates.id })
  if (!estimate) throw new Error('createEstimate: insert returned no row')
  const [row] = await tx
    .insert(estimateVersions)
    .values({ estimateId: estimate.id, version: 1, createdBy: actor.userId })
    .returning({ id: estimateVersions.id })
  if (!row) throw new Error('createEstimate: version insert returned no row')
  await writeVersion(tx, row.id, version)
  return { id: estimate.id, number }
}

export async function listEstimates(tx: Tx, filter: { kind?: EstimateCreateData['kind'] } = {}) {
  const latest = tx
    .selectDistinctOn([estimateVersions.estimateId], {
      estimateId: estimateVersions.estimateId,
      version: estimateVersions.version,
      totalWeight: estimateVersions.totalWeight,
      hpp: estimateVersions.hpp,
      sellingPrice: estimateVersions.sellingPrice,
    })
    .from(estimateVersions)
    .orderBy(estimateVersions.estimateId, desc(estimateVersions.version))
    .as('latest')
  const quoted = tx
    .select({ estimateId: estimateVersions.estimateId, quotes: count().as('quotes') })
    .from(quotes)
    .innerJoin(estimateVersions, eq(estimateVersions.id, quotes.estimateVersionId))
    .groupBy(estimateVersions.estimateId)
    .as('quoted')
  return tx
    .select({
      id: estimates.id,
      number: estimates.number,
      name: estimates.name,
      kind: estimates.kind,
      customerName: customers.name,
      version: latest.version,
      totalWeight: latest.totalWeight,
      hpp: latest.hpp,
      sellingPrice: latest.sellingPrice,
      quotes: sql<number>`coalesce(${quoted.quotes}, 0)::int`,
      updatedAt: estimates.updatedAt,
    })
    .from(estimates)
    .innerJoin(latest, eq(latest.estimateId, estimates.id))
    .leftJoin(customers, eq(customers.id, estimates.customerId))
    .leftJoin(quoted, eq(quoted.estimateId, estimates.id))
    .where(filter.kind ? eq(estimates.kind, filter.kind) : undefined)
    .orderBy(desc(estimates.updatedAt))
}

const margins = (v: { hpp: string; sellingPrice: string }) => {
  const margin = new Decimal(v.sellingPrice).minus(v.hpp)
  const price = new Decimal(v.sellingPrice)
  return {
    margin: margin.toFixed(2),
    marginPercent: price.gt(0) ? margin.dividedBy(price).times(100).toFixed(2) : '0.00',
  }
}

/** An estimate with its versions and one version in full (the latest by default). */
export async function getEstimate(tx: Tx, id: string, { version }: { version?: number } = {}) {
  const [estimate] = await tx
    .select({
      id: estimates.id,
      number: estimates.number,
      name: estimates.name,
      kind: estimates.kind,
      customerId: estimates.customerId,
      customerName: customers.name,
      createdAt: estimates.createdAt,
      updatedAt: estimates.updatedAt,
    })
    .from(estimates)
    .leftJoin(customers, eq(customers.id, estimates.customerId))
    .where(eq(estimates.id, id))
  if (!estimate) throw new DomainError('not_found', 'Estimasi tidak ditemukan')

  const versions = await tx
    .select()
    .from(estimateVersions)
    .where(eq(estimateVersions.estimateId, id))
    .orderBy(desc(estimateVersions.version))
  const madeQuotes = versions.length
    ? await tx
        .select({
          id: quotes.id,
          baseNumber: quotes.baseNumber,
          revision: quotes.revision,
          status: quotes.status,
          total: quotes.total,
          versionId: quotes.estimateVersionId,
        })
        .from(quotes)
        .where(
          inArray(
            quotes.estimateVersionId,
            versions.map((v) => v.id),
          ),
        )
        .orderBy(desc(quotes.createdAt))
    : []
  const latest = versions[0]
  const selected = version ? versions.find((v) => v.version === version) : latest
  if (!selected || !latest) throw new DomainError('not_found', 'Versi estimasi tidak ditemukan')

  const lines = await tx
    .select({
      line: estimateLines,
      materialName: materials.name,
      materialActive: materials.active,
    })
    .from(estimateLines)
    .leftJoin(materials, eq(materials.id, estimateLines.materialId))
    .where(eq(estimateLines.versionId, selected.id))
    .orderBy(asc(estimateLines.position))

  const versionNumber = new Map(versions.map((v) => [v.id, v.version]))
  const lockedIds = new Set(madeQuotes.map((q) => q.versionId))
  return {
    ...estimate,
    versions: versions.map((v) => ({
      id: v.id,
      version: v.version,
      hpp: v.hpp,
      sellingPrice: v.sellingPrice,
      createdAt: v.createdAt,
      locked: lockedIds.has(v.id),
    })),
    quotes: madeQuotes.map(({ baseNumber, revision, versionId, ...q }) => ({
      ...q,
      number: quoteNumber(baseNumber, revision),
      version: versionId ? (versionNumber.get(versionId) ?? null) : null,
    })),
    version: {
      ...selected,
      ...margins(selected),
      latest: selected.id === latest.id,
      locked: lockedIds.has(selected.id),
      lines: lines.map(({ line, materialName, materialActive }) => ({
        id: line.id,
        section: line.section,
        materialId: line.materialId,
        materialName,
        materialActive,
        description: line.description,
        basis: line.basis,
        form: line.form,
        weightPerUnit: line.weightPerUnit,
        stockLength: line.stockLength,
        sheetWidth: line.sheetWidth,
        sheetLength: line.sheetLength,
        length: line.length,
        width: line.width,
        qty: line.qty,
        unit: line.unit,
        unitPrice: line.unitPrice,
        wastePercent: line.wastePercent,
        weight: line.weight,
        stockCount: line.stockCount,
        amount: line.amount,
      })),
    },
  }
}

export type EstimateDetail = Awaited<ReturnType<typeof getEstimate>>

async function lockEstimate(tx: Tx, id: string) {
  const [row] = await tx.select().from(estimates).where(eq(estimates.id, id)).for('update')
  if (!row) throw new DomainError('not_found', 'Estimasi tidak ditemukan')
  return row
}

async function latestVersion(tx: Tx, estimateId: string) {
  const [row] = await tx
    .select()
    .from(estimateVersions)
    .where(eq(estimateVersions.estimateId, estimateId))
    .orderBy(desc(estimateVersions.version))
    .limit(1)
  if (!row) throw new DomainError('not_found', 'Versi estimasi tidak ditemukan')
  return row
}

/** The quote a version was turned into; such a version keeps its numbers. */
async function quoteOfVersion(tx: Tx, versionId: string) {
  const [row] = await tx
    .select({ baseNumber: quotes.baseNumber, revision: quotes.revision })
    .from(quotes)
    .where(eq(quotes.estimateVersionId, versionId))
    .orderBy(asc(quotes.createdAt))
    .limit(1)
  return row ? quoteNumber(row.baseNumber, row.revision) : null
}

/** Saves the header and the latest version, unless a quote was made from it. */
export async function updateEstimate(tx: Tx, id: string, data: EstimateData) {
  await lockEstimate(tx, id)
  const version = await latestVersion(tx, id)
  const quoted = await quoteOfVersion(tx, version.id)
  if (quoted) {
    throw new DomainError(
      'invalid_state',
      `Versi ${version.version} sudah dipakai penawaran ${quoted}. Buat versi baru untuk mengubah angka.`,
    )
  }
  await assertCustomer(tx, data.customerId)
  await tx
    .update(estimates)
    .set({ name: data.name, kind: data.kind, customerId: data.customerId })
    .where(eq(estimates.id, id))
  await writeVersion(tx, version.id, data)
  return getEstimate(tx, id)
}

/** Copies a version (the latest by default) into a new latest version. */
export async function createEstimateVersion(
  tx: Tx,
  id: string,
  { fromVersion }: { fromVersion?: number },
  actor: Actor,
) {
  await lockEstimate(tx, id)
  const [source] = fromVersion
    ? await tx
        .select()
        .from(estimateVersions)
        .where(and(eq(estimateVersions.estimateId, id), eq(estimateVersions.version, fromVersion)))
    : [await latestVersion(tx, id)]
  if (!source) throw new DomainError('not_found', 'Versi estimasi tidak ditemukan')
  const [top] = await tx
    .select({ version: max(estimateVersions.version) })
    .from(estimateVersions)
    .where(eq(estimateVersions.estimateId, id))
  const {
    id: _id,
    tenantId: _tenant,
    version: _version,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    createdBy: _createdBy,
    ...copied
  } = source
  const [row] = await tx
    .insert(estimateVersions)
    .values({ ...copied, version: (top?.version ?? 0) + 1, createdBy: actor.userId })
    .returning({ id: estimateVersions.id, version: estimateVersions.version })
  if (!row) throw new Error('createEstimateVersion: insert returned no row')
  const lines = await tx.select().from(estimateLines).where(eq(estimateLines.versionId, source.id))
  if (lines.length) {
    await tx
      .insert(estimateLines)
      .values(lines.map(({ id: _lineId, tenantId: _t, ...l }) => ({ ...l, versionId: row.id })))
  }
  await tx.update(estimates).set({ updatedAt: new Date() }).where(eq(estimates.id, id))
  return row
}

/** An estimate goes only while no quote was made from it. */
export async function deleteEstimate(tx: Tx, id: string) {
  await lockEstimate(tx, id)
  const [quoted] = await tx
    .select({ id: quotes.id })
    .from(quotes)
    .innerJoin(estimateVersions, eq(estimateVersions.id, quotes.estimateVersionId))
    .where(eq(estimateVersions.estimateId, id))
    .limit(1)
  if (quoted) {
    throw new DomainError('invalid_state', 'Estimasi yang sudah jadi penawaran tidak bisa dihapus')
  }
  await tx.delete(estimates).where(eq(estimates.id, id))
  return { id }
}

/**
 * Makes a draft quote from the latest version: one lump-sum line at the
 * selling price. The HPP breakdown never goes on the quote.
 */
export async function createQuoteFromEstimate(
  tx: Tx,
  id: string,
  input: { customerId: string | null; description?: string | null },
  actor: Actor,
) {
  const estimate = await lockEstimate(tx, id)
  const version = await latestVersion(tx, id)
  const customerId = input.customerId ?? estimate.customerId
  if (!customerId) throw new DomainError('invalid_input', 'Pilih customer untuk penawaran ini')
  if (!new Decimal(version.sellingPrice).gt(0)) {
    throw new DomainError('invalid_state', 'Harga jual masih 0. Lengkapi harga di estimasi dulu.')
  }
  await assertCustomer(tx, customerId)
  if (!estimate.customerId) {
    await tx.update(estimates).set({ customerId }).where(eq(estimates.id, id))
  }
  const defaults = await quoteDefaults(tx)
  const data = quoteInput.parse({
    customerId,
    subject: estimate.name,
    issueDate: defaults.issueDate,
    validUntil: defaults.validUntil,
    terms: defaults.terms ?? '',
    taxMode: defaults.taxMode,
    items: [
      {
        description: input.description || estimate.name,
        qty: '1',
        unit: 'ls',
        unitPrice: version.sellingPrice,
      },
    ],
  })
  const quote = await createQuote(tx, data, actor)
  await tx.update(quotes).set({ estimateVersionId: version.id }).where(eq(quotes.id, quote.id))
  return { id: quote.id, number: quote.number, version: version.version }
}

// ── Templates ──

export async function listEstimateTemplates(tx: Tx) {
  await ensureCostingSetup(tx)
  return tx
    .select({
      id: estimateTemplates.id,
      code: estimateTemplates.code,
      name: estimateTemplates.name,
      kind: estimateTemplates.kind,
      overheadPercent: estimateTemplates.overheadPercent,
      markupPercent: estimateTemplates.markupPercent,
      roundingStep: estimateTemplates.roundingStep,
      lineCount: sql<number>`jsonb_array_length(${estimateTemplates.lines})`,
      createdAt: estimateTemplates.createdAt,
    })
    .from(estimateTemplates)
    .orderBy(asc(estimateTemplates.kind), asc(estimateTemplates.name))
}

/** Saves a version of an estimate (the latest by default) as a template. */
export async function saveEstimateTemplate(
  tx: Tx,
  estimateId: string,
  input: { name: string; kind: EstimateCreateData['kind']; version?: number },
  actor: Actor,
) {
  const detail = await getEstimate(tx, estimateId, { version: input.version })
  const v = detail.version
  if (v.lines.length === 0) throw new DomainError('invalid_state', 'Estimasi ini belum punya baris')
  const [row] = await tx
    .insert(estimateTemplates)
    .values({
      name: input.name,
      kind: input.kind,
      overheadPercent: v.overheadPercent,
      markupPercent: v.markupPercent,
      roundingStep: v.roundingStep,
      lines: v.lines.map(
        (l): TemplateLine => ({
          section: l.section,
          materialId: l.materialId,
          description: l.description,
          basis: l.basis,
          length: l.length,
          width: l.width,
          qty: l.basis === 'per_kg' ? '1' : l.qty,
          unit: l.unit,
          unitPrice: l.unitPrice,
          wastePercent: l.wastePercent,
        }),
      ),
      createdBy: actor.userId,
    })
    .returning({ id: estimateTemplates.id })
  if (!row) throw new Error('saveEstimateTemplate: insert returned no row')
  return row
}

export async function updateEstimateTemplate(
  tx: Tx,
  id: string,
  data: { name: string; kind: EstimateCreateData['kind'] },
) {
  const [row] = await tx
    .update(estimateTemplates)
    .set(data)
    .where(eq(estimateTemplates.id, id))
    .returning({ id: estimateTemplates.id })
  if (!row) throw new DomainError('not_found', 'Template tidak ditemukan')
  return row
}

export async function deleteEstimateTemplate(tx: Tx, id: string) {
  const [row] = await tx
    .delete(estimateTemplates)
    .where(eq(estimateTemplates.id, id))
    .returning({ id: estimateTemplates.id })
  if (!row) throw new DomainError('not_found', 'Template tidak ditemukan')
  return row
}

// ── Project budget ──

/**
 * Planned costs of projects whose quote came from an estimate, by project:
 * the estimate version's costs mapped to project cost types.
 */
export async function projectBudgets(tx: Tx, projectIds: string[]) {
  if (projectIds.length === 0) return new Map<string, ProjectBudget>()
  const rows = await tx
    .select({
      projectId: projects.id,
      estimateId: estimates.id,
      number: estimates.number,
      name: estimates.name,
      version: estimateVersions,
    })
    .from(projects)
    .innerJoin(quotes, eq(quotes.id, projects.quoteId))
    .innerJoin(estimateVersions, eq(estimateVersions.id, quotes.estimateVersionId))
    .innerJoin(estimates, eq(estimates.id, estimateVersions.estimateId))
    .where(inArray(projects.id, projectIds))
  return new Map(
    rows.map((r): [string, ProjectBudget] => [
      r.projectId,
      {
        estimate: {
          id: r.estimateId,
          number: r.number,
          name: r.name,
          version: r.version.version,
        },
        budget: budgetByCostType(r.version),
        overhead: r.version.overhead,
        hpp: r.version.hpp,
        sellingPrice: r.version.sellingPrice,
      },
    ]),
  )
}

export interface ProjectBudget {
  estimate: { id: string; number: string; name: string; version: number }
  budget: ReturnType<typeof budgetByCostType>
  overhead: string
  hpp: string
  sellingPrice: string
}

export async function projectBudget(tx: Tx, projectId: string) {
  return (await projectBudgets(tx, [projectId])).get(projectId) ?? null
}
