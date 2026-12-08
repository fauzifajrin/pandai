// Surat jalan and BAST against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  bastDefaults,
  bastInput,
  bastOpening,
  bastStatement,
  createBast,
  createCustomer,
  createDeliveryOrder,
  createInvoice,
  createProject,
  createQuote,
  DomainError,
  deleteBast,
  deleteDeliveryOrder,
  deliveryDefaults,
  deliveryOrderInput,
  getBast,
  getDeliveryOrder,
  getInvoice,
  getProject,
  getTenantSettings,
  invoiceDefaults,
  invoiceInput,
  listBasts,
  listDeliveryOrders,
  projectBilling,
  projectHandovers,
  projectInput,
  quoteInput,
  setBastStatus,
  setDeliveryStatus,
  setInvoiceStatus,
  todayIn,
  transitionQuote,
  updateBast,
  updateDeliveryOrder,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenantA = `sj-a-${run}`
const tenantB = `sj-b-${run}`
const userId = `sj-user-${run}`
const actor = { userId, name: 'Admin Gudang' }

const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantA, fn)
const asB = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantB, fn)

const today = todayIn()
const year = today.slice(0, 4)
const month = today.slice(5, 7)
let customerId = ''
let projectId = ''
let plainProjectId = ''

async function rejects(promise: Promise<unknown>, message: RegExp) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(DomainError)
  expect((error as Error).message).toMatch(message)
}

const deliveryFrom = async (project: string, change?: (v: Record<string, unknown>) => void) => {
  const defaults = await asA((tx) => deliveryDefaults(tx, project))
  const values: Record<string, unknown> = structuredClone(defaults.values)
  change?.(values)
  return deliveryOrderInput.parse(values)
}

const bastFrom = async (project: string, overrides: Record<string, unknown> = {}) => {
  const defaults = await asA((tx) => bastDefaults(tx, project))
  return bastInput.parse({ ...defaults.values, ...overrides })
}

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenantA, name: 'CV Kirim Alpha', slug: tenantA },
    { id: tenantB, name: 'CV Kirim Beta', slug: tenantB },
  ])
  await admin.insert(schema.user).values({ id: userId, name: 'Admin', email: `${userId}@x.test` })
  await asA((tx) => getTenantSettings(tx))
  await admin
    .update(schema.tenantSettings)
    .set({
      signerName: 'Budi Santoso',
      signerTitle: 'Direktur',
      companyAddress: 'Jl. Industri 12, Cikarang',
      documentCity: 'Cikarang',
    })
    .where(eq(schema.tenantSettings.tenantId, tenantA))
  const customer = await asA((tx) =>
    createCustomer(tx, { name: 'PT Sinar Baja', address: 'Kawasan MM2100 Blok A', phone: '0812' }),
  )
  customerId = customer.id
  const quote = await asA((tx) =>
    createQuote(
      tx,
      quoteInput.parse({
        customerId,
        attention: 'Pak Hendra',
        subject: 'Railing tangga stainless',
        issueDate: today,
        validUntil: today,
        taxMode: 'none',
        items: [
          { description: 'Railing SS304', qty: '10', unit: 'm', unitPrice: '1.000.000' },
          { description: 'Pintu panel', qty: '2', unit: 'unit', unitPrice: '5.000.000' },
        ],
      }),
      { userId },
    ),
  )
  await asA((tx) => transitionQuote(tx, quote.id, 'send', actor))
  await asA((tx) => transitionQuote(tx, quote.id, 'accept', actor))
  const project = await asA((tx) =>
    createProject(
      tx,
      projectInput.parse({
        quoteId: quote.id,
        name: 'Railing gedung B',
        customerId,
        location: 'Gedung B, Cikarang',
        poNumber: 'PO-7781',
        contractValue: '20.000.000',
        taxMode: 'none',
        terms: [
          { label: 'DP', percent: '50' },
          { label: 'Pelunasan', percent: '50', note: 'setelah BAST', requiresBast: true },
        ],
      }),
      actor,
    ),
  )
  projectId = project.id
  const plain = await asA((tx) =>
    createProject(
      tx,
      projectInput.parse({
        name: 'Perbaikan kanopi',
        customerId,
        contractValue: '5.000.000',
        taxMode: 'none',
        terms: [],
      }),
      actor,
    ),
  )
  plainProjectId = plain.id
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenantA, tenantB]))
  await admin.delete(schema.user).where(eq(schema.user.id, userId))
  await app.$client.end()
  await admin.$client.end()
})

describe('surat jalan', () => {
  it('starts from the quote lines still to send and numbers per month', async () => {
    const defaults = await asA((tx) => deliveryDefaults(tx, projectId))
    expect(defaults.values).toMatchObject({
      shipTo: 'Gedung B, Cikarang',
      recipientName: 'Pak Hendra',
      items: [
        { description: 'Railing SS304', qty: '10', unit: 'm' },
        { description: 'Pintu panel', qty: '2', unit: 'unit' },
      ],
    })
    // First delivery: 6 m of railing and an extra line that isn't on the quote.
    const data = await deliveryFrom(projectId, (v) => {
      const items = v.items as Record<string, unknown>[]
      v.items = [
        { ...items[0], qty: '6' },
        { quoteItemId: null, description: 'Baut dynabolt', qty: '40', unit: 'pcs', notes: '' },
      ]
      v.vehicle = 'Colt diesel B 9123 KX'
      v.driverName = 'Joko'
    })
    const order = await asA((tx) => createDeliveryOrder(tx, data, actor))
    expect(order).toMatchObject({
      number: `SJ/${year}/${month}/0001`,
      status: 'draft',
      customer: { name: 'PT Sinar Baja' },
      vehicle: 'Colt diesel B 9123 KX',
      items: [
        { description: 'Railing SS304', qty: '6.000' },
        { description: 'Baut dynabolt', qty: '40.000', quoteItemId: null },
      ],
    })
    // What's left counts the draft too.
    const next = await asA((tx) => deliveryDefaults(tx, projectId))
    expect(next.values.items.map((i) => [i.description, i.qty])).toEqual([
      ['Railing SS304', '4'],
      ['Pintu panel', '2'],
    ])
  })

  it('refuses more than is left to send', async () => {
    const data = await deliveryFrom(projectId, (v) => {
      const items = v.items as Record<string, unknown>[]
      v.items = [{ ...items[0], qty: '5' }]
    })
    await rejects(
      asA((tx) => createDeliveryOrder(tx, data, actor)),
      /Railing SS304.*sisa yang belum dikirim tinggal 4 m/,
    )
  })

  it('sends, moves the project to delivery, and records who received it', async () => {
    const [order] = await asA((tx) => listDeliveryOrders(tx, { project: projectId }))
    if (!order) throw new Error('no order')
    await asA((tx) => setDeliveryStatus(tx, order.id, { action: 'send' }, actor))
    const project = await asA((tx) => getProject(tx, projectId))
    expect(project.status).toBe('delivery')
    expect(project.activities[0]).toMatchObject({
      toStatus: 'delivery',
      note: `Surat jalan ${order.number} dikirim`,
    })

    // Still editable while on the road; the line can't grow past what's left.
    const current = await asA((tx) => getDeliveryOrder(tx, order.id))
    const edited = deliveryOrderInput.parse({
      ...current,
      projectId,
      items: current.items.map((i) => ({
        ...i,
        qty: i.description === 'Railing SS304' ? '10' : i.qty,
      })),
    })
    const saved = await asA((tx) => updateDeliveryOrder(tx, order.id, edited))
    expect(saved.items[0]?.qty).toBe('10.000')
    await rejects(
      asA((tx) =>
        updateDeliveryOrder(tx, order.id, {
          ...edited,
          items: edited.items.map((i) => ({ ...i, qty: '11' })),
        }),
      ),
      /sisa yang belum dikirim tinggal 10 m/,
    )

    const received = await asA((tx) =>
      setDeliveryStatus(
        tx,
        order.id,
        { action: 'deliver', receivedBy: 'Hendra', receivedDate: today, signedFileId: null },
        actor,
      ),
    )
    expect(received).toMatchObject({ status: 'delivered', receivedBy: 'Hendra' })
    await rejects(
      asA((tx) => setDeliveryStatus(tx, order.id, { action: 'cancel', reason: null }, actor)),
      /sudah diterima/,
    )
    await rejects(
      asA((tx) => updateDeliveryOrder(tx, order.id, edited)),
      /sudah diterima/,
    )

    const handovers = await asA((tx) => projectHandovers(tx, projectId))
    expect(handovers.progress).toMatchObject([
      { description: 'Railing SS304', ordered: '10.000', delivered: '10.000', remaining: '0.000' },
      { description: 'Pintu panel', ordered: '2.000', delivered: '0.000', remaining: '2.000' },
    ])
  })

  it('cancels a sent one and deletes only drafts', async () => {
    const order = await asA(async (tx) =>
      createDeliveryOrder(tx, await deliveryFrom(projectId), actor),
    )
    expect(order.items).toEqual([expect.objectContaining({ description: 'Pintu panel' })])
    await asA((tx) => setDeliveryStatus(tx, order.id, { action: 'send' }, actor))
    await rejects(
      asA((tx) => deleteDeliveryOrder(tx, order.id)),
      /Hanya draft/,
    )
    await asA((tx) =>
      setDeliveryStatus(tx, order.id, { action: 'cancel', reason: 'Truk rusak' }, actor),
    )
    // Cancelled lines go back to the remaining.
    const again = await asA((tx) => deliveryDefaults(tx, projectId))
    expect(again.values.items).toEqual([
      expect.objectContaining({ description: 'Pintu panel', qty: '2' }),
    ])

    const draft = await asA(async (tx) =>
      createDeliveryOrder(tx, await deliveryFrom(projectId), actor),
    )
    await asA((tx) => deleteDeliveryOrder(tx, draft.id))
    await rejects(
      asA((tx) => getDeliveryOrder(tx, draft.id)),
      /tidak ditemukan/,
    )
  })

  it('works without a quote, with typed lines only', async () => {
    const defaults = await asA((tx) => deliveryDefaults(tx, plainProjectId))
    expect(defaults.context.progress).toEqual([])
    expect(defaults.values.shipTo).toBe('Kawasan MM2100 Blok A')
    const data = await deliveryFrom(plainProjectId, (v) => {
      v.items = [{ quoteItemId: null, description: 'Kanopi', qty: '1', unit: 'set', notes: '' }]
    })
    const order = await asA((tx) => createDeliveryOrder(tx, data, actor))
    expect(order.items).toHaveLength(1)
  })
})

describe('BAST', () => {
  it('prints the opening line and statement', () => {
    expect(bastOpening('2026-12-08')).toBe(
      'Pada hari ini Selasa tanggal 08 bulan Desember tahun 2026',
    )
    expect(bastStatement({ scopeOfWork: 'railing', progress: 50 })).toContain(
      'pekerjaan railing dengan prestasi 50%',
    )
  })

  it('takes the parties from the customer and company, then from the last BAST', async () => {
    const defaults = await asA((tx) => bastDefaults(tx, projectId))
    expect(defaults.values).toMatchObject({
      scopeOfWork: 'Railing tangga stainless',
      reference: 'PO-7781',
      progress: '100',
      location: 'Cikarang',
      party1Name: 'Pak Hendra',
      party1Company: 'PT Sinar Baja',
      party1Address: 'Kawasan MM2100 Blok A',
      party2Name: 'Budi Santoso',
      party2Title: 'Direktur',
      party2Company: 'CV Kirim Alpha',
      party2Address: 'Jl. Industri 12, Cikarang',
    })

    const bast = await asA(async (tx) =>
      createBast(
        tx,
        await bastFrom(projectId, { progress: '50', party1Title: 'Site manager' }),
        actor,
      ),
    )
    expect(bast).toMatchObject({ number: `BAST/${year}/0001`, status: 'draft', progress: 50 })
    const next = await asA((tx) => bastDefaults(tx, projectId))
    expect(next.values.party1Title).toBe('Site manager')
    expect(next.context.lastProgress).toBe(50)
  })

  it('needs a signed BAST to bill a termin that requires one', async () => {
    const billing = await asA((tx) => projectBilling(tx, projectId))
    const pelunasan = billing.terms.find((t) => t.label === 'Pelunasan')
    expect(pelunasan?.requiresBast).toBe(true)
    if (!pelunasan) throw new Error('no termin')

    // No signed BAST yet: the default leaves it empty and saving refuses.
    const defaults = await asA((tx) => invoiceDefaults(tx, { term: pelunasan.id }))
    expect(defaults.values.bastId).toBeNull()
    expect(defaults.context.term?.requiresBast).toBe(true)
    await rejects(
      asA((tx) => createInvoice(tx, invoiceInput.parse(defaults.values), actor)),
      /perlu BAST yang sudah ditandatangani/,
    )

    // A draft BAST can't be attached.
    const [draft] = await asA((tx) => listBasts(tx, { project: projectId }))
    if (!draft) throw new Error('no bast')
    await rejects(
      asA((tx) =>
        createInvoice(tx, invoiceInput.parse({ ...defaults.values, bastId: draft.id }), actor),
      ),
      /sudah ditandatangani/,
    )

    // Raise it to 100%, sign it: the project completes and the invoice can be made.
    const full = await asA(async (tx) =>
      updateBast(tx, draft.id, await bastFrom(projectId, { progress: '100' })),
    )
    expect(full.progress).toBe(100)
    await asA((tx) => setBastStatus(tx, draft.id, { action: 'sign', signedFileId: null }, actor))
    expect((await asA((tx) => getProject(tx, projectId))).status).toBe('completed')
    await rejects(
      asA(async (tx) => updateBast(tx, draft.id, await bastFrom(projectId))),
      /tidak bisa diubah/,
    )

    const ready = await asA((tx) => invoiceDefaults(tx, { term: pelunasan.id }))
    expect(ready.values.bastId).toBe(draft.id)
    const invoice = await asA((tx) => createInvoice(tx, invoiceInput.parse(ready.values), actor))
    expect((await asA((tx) => getInvoice(tx, invoice.id))).bast).toMatchObject({
      number: `BAST/${year}/0001`,
      progress: 100,
    })
    expect((await asA((tx) => getBast(tx, draft.id))).invoices).toEqual([
      expect.objectContaining({ number: invoice.number }),
    ])

    // Attached to a live invoice: can't be cancelled until the invoice lets go.
    await rejects(
      asA((tx) => setBastStatus(tx, draft.id, { action: 'cancel', reason: null }, actor)),
      /dilampirkan di invoice/,
    )
    await asA((tx) => setInvoiceStatus(tx, invoice.id, { action: 'cancel', reason: null }))
    await asA((tx) =>
      setBastStatus(tx, draft.id, { action: 'cancel', reason: 'Salah tanggal' }, actor),
    )
    await rejects(
      asA((tx) => deleteBast(tx, draft.id)),
      /Hanya draft/,
    )
  })

  it("rejects another project's BAST and keeps tenants apart", async () => {
    const other = await asA(async (tx) =>
      createBast(tx, await bastFrom(plainProjectId, { party1Name: 'Hendra' }), actor),
    )
    await asA((tx) => setBastStatus(tx, other.id, { action: 'sign', signedFileId: null }, actor))
    const billing = await asA((tx) => projectBilling(tx, projectId))
    const dp = billing.terms.find((t) => t.label === 'DP')
    if (!dp) throw new Error('no termin')
    const defaults = await asA((tx) => invoiceDefaults(tx, { term: dp.id }))
    await rejects(
      asA((tx) =>
        createInvoice(tx, invoiceInput.parse({ ...defaults.values, bastId: other.id }), actor),
      ),
      /proyek lain/,
    )

    expect(await asB((tx) => listDeliveryOrders(tx))).toEqual([])
    expect(await asB((tx) => listBasts(tx))).toEqual([])
    await rejects(
      asB((tx) => getBast(tx, other.id)),
      /tidak ditemukan/,
    )
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
