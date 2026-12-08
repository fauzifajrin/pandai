// HPP estimates against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createCustomer,
  createEstimate,
  createEstimateVersion,
  createMaterial,
  createProject,
  createQuoteFromEstimate,
  DomainError,
  deleteEstimate,
  deleteMaterial,
  estimateCreateInput,
  estimateInput,
  getEstimate,
  getQuote,
  getTenantSettings,
  listEstimates,
  listEstimateTemplates,
  listMaterials,
  materialInput,
  projectBudget,
  projectInput,
  reviseQuote,
  saveEstimateTemplate,
  todayIn,
  transitionQuote,
  updateEstimate,
  updateMaterialPrices,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenantA = `est-a-${run}`
const tenantB = `est-b-${run}`
const userId = `est-user-${run}`
const actor = { userId, name: 'Estimator' }

const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantA, fn)
const asB = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantB, fn)

const year = todayIn().slice(0, 4)
let customerId = ''
let wfId = ''
let hollowId = ''

async function rejects(promise: Promise<unknown>, message: RegExp) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(DomainError)
  expect((error as Error).message).toMatch(message)
}

const save = (overrides: Record<string, unknown> = {}) =>
  estimateInput.parse({
    name: 'Kanopi carport rumah Pak Andi',
    kind: 'canopy',
    customerId: '',
    overheadPercent: '10',
    markupPercent: '20',
    roundingStep: 10_000,
    lines: [
      {
        section: 'material',
        materialId: wfId,
        description: 'Balok WF 150',
        basis: 'kg',
        length: '6',
        qty: '4',
        unit: 'pcs',
        unitPrice: '15.000',
        wastePercent: '5',
      },
      {
        section: 'material',
        materialId: hollowId,
        description: 'Rangka hollow',
        basis: 'stock',
        length: '6',
        qty: '12',
        unit: 'pcs',
        unitPrice: '120.000',
        wastePercent: '5',
      },
      {
        section: 'consumable',
        description: 'Kawat las, gas',
        basis: 'percent',
        qty: '5',
        unit: '%',
      },
      {
        section: 'labor',
        description: 'Upah fabrikasi',
        basis: 'per_kg',
        qty: '1',
        unit: 'kg',
        unitPrice: '4.000',
      },
      {
        section: 'transport',
        description: 'Pengiriman',
        basis: 'unit',
        qty: '1',
        unit: 'rit',
        unitPrice: '1.500.000',
      },
    ],
    ...overrides,
  })

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenantA, name: 'CV Hitung Alpha', slug: tenantA },
    { id: tenantB, name: 'CV Hitung Beta', slug: tenantB },
  ])
  await admin
    .insert(schema.user)
    .values({ id: userId, name: 'Estimator', email: `${userId}@x.test` })
  await asA((tx) => getTenantSettings(tx))
  const customer = await asA((tx) => createCustomer(tx, { name: 'Andi Wijaya', phone: '0813' }))
  customerId = customer.id
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenantA, tenantB]))
  await admin.delete(schema.user).where(eq(schema.user.id, userId))
  await app.$client.end()
  await admin.$client.end()
})

describe('material catalog', () => {
  it('seeds the built-in catalog and starter templates once per tenant', async () => {
    const list = await asA((tx) => listMaterials(tx))
    expect(list.length).toBeGreaterThan(80)
    const wf = list.find((m) => m.code === 'wf-150x75x5x7')
    expect(wf).toMatchObject({
      name: 'WF 150×75×5×7',
      weightPerUnit: '14.0000',
      priceBasis: 'kg',
      price: '0.00',
    })
    wfId = wf?.id ?? ''
    hollowId = list.find((m) => m.code === 'hollow-40x40x1.6')?.id ?? ''
    // Seeding again adds nothing.
    expect(await asA((tx) => listMaterials(tx))).toHaveLength(list.length)

    const templates = await asA((tx) => listEstimateTemplates(tx))
    expect(templates.map((t) => t.code).sort()).toEqual([
      'canopy',
      'grating',
      'railing',
      'steel_structure',
    ])
    const [canopy] = await admin
      .select({ lines: schema.estimateTemplates.lines })
      .from(schema.estimateTemplates)
      .where(eq(schema.estimateTemplates.id, templates.find((t) => t.code === 'canopy')?.id ?? ''))
    const materialLines = canopy?.lines.filter((l) => l.section === 'material') ?? []
    expect(materialLines.every((l) => l.materialId)).toBe(true)
  })

  it('keeps own items per tenant, sets prices in bulk and refuses deleting used items', async () => {
    const own = await asA((tx) =>
      createMaterial(
        tx,
        materialInput.parse({
          category: 'other',
          name: 'Plat bordes 3,2 mm',
          form: 'sheet',
          weightPerUnit: '26,7',
          sheetWidth: '1,22',
          sheetLength: '2,44',
          unit: 'lembar',
          priceBasis: 'stock',
          price: '1.250.000',
        }),
      ),
    )
    expect(own).toMatchObject({
      code: null,
      weightPerUnit: '26.7000',
      price: '1250000.00',
      stockLength: null,
    })
    expect((await asB((tx) => listMaterials(tx))).some((m) => m.id === own.id)).toBe(false)
    expect(
      materialInput.safeParse({
        category: 'plate',
        name: 'X',
        form: 'sheet',
        weightPerUnit: '1',
        unit: 'lembar',
        priceBasis: 'stock',
        price: '0',
      }).success,
    ).toBe(false)

    await asA((tx) =>
      updateMaterialPrices(tx, {
        prices: [
          { id: wfId, price: '15000' },
          { id: hollowId, price: '120000' },
        ],
      }),
    )
    const list = await asA((tx) => listMaterials(tx))
    expect(list.find((m) => m.id === wfId)?.price).toBe('15000.00')
  })
})

describe('estimates', () => {
  let estimateId = ''

  it('starts from a template with today’s catalog prices', async () => {
    const templates = await asA((tx) => listEstimateTemplates(tx))
    const canopy = templates.find((t) => t.code === 'canopy')
    const created = await asA((tx) =>
      createEstimate(
        tx,
        estimateCreateInput.parse({
          name: 'Kanopi dari template',
          kind: 'canopy',
          templateId: canopy?.id,
        }),
        actor,
      ),
    )
    expect(created.number).toBe(`EST-${year}-001`)
    const detail = await asA((tx) => getEstimate(tx, created.id))
    expect(detail.version).toMatchObject({
      version: 1,
      latest: true,
      locked: false,
      overheadPercent: '10.00',
    })
    expect(detail.version.lines).toHaveLength(canopy?.lineCount ?? -1)
    const wfLine = detail.version.lines.find((l) => l.materialId === wfId)
    expect(wfLine).toMatchObject({
      unitPrice: '15000.00',
      weight: '336.000',
      weightPerUnit: '14.0000',
    })
  })

  it('saves lines and totals worked out on the server', async () => {
    const created = await asA((tx) =>
      createEstimate(
        tx,
        estimateCreateInput.parse({ name: 'Kanopi carport', kind: 'canopy' }),
        actor,
      ),
    )
    estimateId = created.id
    expect(created.number).toBe(`EST-${year}-002`)
    const detail = await asA((tx) => updateEstimate(tx, estimateId, save()))
    expect(detail.version).toMatchObject({
      totalWeight: '474.960',
      materialCost: '6852000.00',
      consumableCost: '342600.00',
      laborCost: '1899840.00',
      transportCost: '1500000.00',
      directCost: '10594440.00',
      overhead: '1059444.00',
      hpp: '11653884.00',
      sellingPrice: '13990000.00',
      margin: '2336116.00',
      marginPercent: '16.70',
    })
    const perKg = detail.version.lines.find((l) => l.basis === 'per_kg')
    expect(perKg).toMatchObject({ qty: '474.960', unit: 'kg', amount: '1899840.00' })
    const hollow = detail.version.lines.find((l) => l.basis === 'stock')
    expect(hollow).toMatchObject({ stockCount: 13, stockLength: '6.0000', amount: '1560000.00' })

    const listed = await asA((tx) => listEstimates(tx))
    expect(listed.find((e) => e.id === estimateId)).toMatchObject({
      version: 1,
      sellingPrice: '13990000.00',
      quotes: 0,
    })
    expect(await asB((tx) => listEstimates(tx))).toEqual([])
  })

  it('refuses a cut line without a length or with a counted material', async () => {
    const lines = save().lines
    const noLength = { ...lines[0], length: null } as (typeof lines)[number]
    await rejects(
      asA((tx) => updateEstimate(tx, estimateId, save({ lines: [noLength] }))),
      /isi panjang/,
    )
    const list = await asA((tx) => listMaterials(tx))
    const paint = list.find((m) => m.code === 'paint-primer')
    const wrong = { ...lines[0], materialId: paint?.id } as (typeof lines)[number]
    await rejects(
      asA((tx) => updateEstimate(tx, estimateId, save({ lines: [wrong] }))),
      /dihitung per satuan/,
    )
    expect(
      estimateInput.safeParse({ ...save(), lines: [{ ...lines[0], materialId: '' }] }).success,
    ).toBe(false)
  })

  it('turns the latest version into a quote with one lump-sum line', async () => {
    await rejects(
      asA((tx) => createQuoteFromEstimate(tx, estimateId, { customerId: null }, actor)),
      /Pilih customer/,
    )
    const made = await asA((tx) => createQuoteFromEstimate(tx, estimateId, { customerId }, actor))
    expect(made.version).toBe(1)
    const quote = await asA((tx) => getQuote(tx, made.id))
    expect(quote).toMatchObject({
      status: 'draft',
      subject: 'Kanopi carport rumah Pak Andi',
      subtotal: '13990000.00',
    })
    expect(quote.items).toHaveLength(1)
    expect(quote.items[0]).toMatchObject({ qty: '1.000', unit: 'ls', unitPrice: '13990000.00' })

    const detail = await asA((tx) => getEstimate(tx, estimateId))
    expect(detail.customerId).toBe(customerId)
    expect(detail.version.locked).toBe(true)
    expect(detail.quotes).toEqual([expect.objectContaining({ id: made.id, version: 1 })])
    await rejects(
      asA((tx) => updateEstimate(tx, estimateId, save())),
      /Buat versi baru/,
    )
    await rejects(
      asA((tx) => deleteEstimate(tx, estimateId)),
      /tidak bisa dihapus/,
    )
    await rejects(
      asA((tx) => deleteMaterial(tx, wfId)),
      /Nonaktifkan/,
    )
  })

  it('copies the version into a new editable one', async () => {
    const v2 = await asA((tx) => createEstimateVersion(tx, estimateId, {}, actor))
    expect(v2.version).toBe(2)
    const detail = await asA((tx) => getEstimate(tx, estimateId))
    expect(detail.version).toMatchObject({ version: 2, locked: false, sellingPrice: '13990000.00' })
    expect(detail.version.lines).toHaveLength(5)
    const updated = await asA((tx) =>
      updateEstimate(tx, estimateId, save({ customerId, markupPercent: '25' })),
    )
    expect(updated.version.sellingPrice).toBe('14570000.00')
    const v1 = await asA((tx) => getEstimate(tx, estimateId, { version: 1 }))
    expect(v1.version).toMatchObject({ latest: false, locked: true, sellingPrice: '13990000.00' })
    expect(detail.versions.map((v) => [v.version, v.locked])).toEqual([
      [2, false],
      [1, true],
    ])
  })

  it('saves a version as a template', async () => {
    const before = (await asA((tx) => listEstimateTemplates(tx))).length
    await asA((tx) =>
      saveEstimateTemplate(tx, estimateId, { name: 'Carport standar', kind: 'canopy' }, actor),
    )
    const templates = await asA((tx) => listEstimateTemplates(tx))
    expect(templates).toHaveLength(before + 1)
    expect(templates.find((t) => t.name === 'Carport standar')).toMatchObject({
      markupPercent: '25.00',
      lineCount: 5,
    })
  })

  it('gives the project of an accepted quote its budget, also after a revision', async () => {
    const made = await asA((tx) =>
      createQuoteFromEstimate(tx, estimateId, { customerId: null }, actor),
    )
    await asA((tx) => transitionQuote(tx, made.id, 'send', actor))
    const revised = await asA((tx) => reviseQuote(tx, made.id, { userId }))
    await asA((tx) => transitionQuote(tx, revised.id, 'send', actor))
    await asA((tx) => transitionQuote(tx, revised.id, 'accept', actor))
    const project = await asA((tx) =>
      createProject(
        tx,
        projectInput.parse({
          quoteId: revised.id,
          name: 'Kanopi carport',
          customerId,
          contractValue: '14.570.000',
          taxMode: 'none',
          terms: [{ label: 'Lunas', percent: '100' }],
        }),
        actor,
      ),
    )
    const budget = await asA((tx) => projectBudget(tx, project.id))
    expect(budget).toMatchObject({
      estimate: { id: estimateId, version: 2 },
      budget: {
        material: '7194600.00',
        labor: '1899840.00',
        subcontract: '0.00',
        other: '1500000.00',
      },
      overhead: '1059444.00',
      hpp: '11653884.00',
    })
    expect(await asB((tx) => projectBudget(tx, project.id))).toBeNull()
  })

  it('deletes an estimate no quote was made from', async () => {
    const created = await asA((tx) =>
      createEstimate(tx, estimateCreateInput.parse({ name: 'Batal', kind: 'other' }), actor),
    )
    await asA((tx) => deleteEstimate(tx, created.id))
    await rejects(
      asA((tx) => getEstimate(tx, created.id)),
      /tidak ditemukan/,
    )
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
