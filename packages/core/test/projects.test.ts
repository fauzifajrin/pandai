// Projects against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createCustomer,
  createProject,
  createQuote,
  DomainError,
  getProject,
  getQuote,
  listProjects,
  type ProjectData,
  projectDefaults,
  projectInput,
  quoteInput,
  setProjectStatus,
  sumDecimals,
  todayIn,
  transitionQuote,
  updateProject,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenantA = `project-a-${run}`
const tenantB = `project-b-${run}`
const userId = `project-user-${run}`
const actor = { userId, name: 'Project Tester' }
const year = todayIn().slice(0, 4)
let customerA = ''
let otherCustomerA = ''
let customerB = ''

const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantA, fn)
const asB = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantB, fn)

function project(overrides: Record<string, unknown> = {}): ProjectData {
  return projectInput.parse({
    name: 'Kanopi baja ringan area parkir',
    customerId: customerA,
    location: 'Jl. Industri Raya Blok C, Cikarang',
    poNumber: 'PO/2026/0815',
    poDate: todayIn(),
    startDate: todayIn(),
    targetDate: '',
    contractValue: '100.000.000',
    taxMode: 'none',
    terms: [
      { label: 'DP', percent: '30', note: 'sebelum fabrikasi' },
      { label: 'Progres', percent: '40' },
      { label: 'Pelunasan', percent: '25', note: 'setelah BAST' },
      { label: 'Retensi', percent: '5', note: 'setelah masa pemeliharaan' },
    ],
    notes: '',
    ...overrides,
  })
}

/** A quote of Rp 48.500.000 before PPN, accepted by the customer. */
async function acceptedQuote(customerId = customerA) {
  const quote = await asA((tx) =>
    createQuote(
      tx,
      quoteInput.parse({
        customerId,
        subject: 'Handrail & tangga mezzanine gudang B',
        issueDate: todayIn(),
        validUntil: todayIn(),
        paymentTerms: 'DP 30% · 70% setelah BAST',
        taxMode: 'ppn_dpp_nilai_lain',
        items: [
          { description: 'Handrail SS304', qty: '24', unit: 'm1', unitPrice: '1.250.000' },
          { description: 'Tangga baja', qty: '1', unit: 'ls', unitPrice: '18.500.000' },
        ],
      }),
      { userId },
    ),
  )
  await asA((tx) => transitionQuote(tx, quote.id, 'send', actor))
  return asA((tx) => transitionQuote(tx, quote.id, 'accept', actor))
}

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenantA, name: 'CV Alpha Baja', slug: tenantA },
    { id: tenantB, name: 'CV Beta Baja', slug: tenantB },
  ])
  await admin
    .insert(schema.user)
    .values({ id: userId, name: 'Project Tester', email: `${userId}@example.test` })
  customerA = (await asA((tx) => createCustomer(tx, { name: 'PT Sinar Baja Karawang' }))).id
  otherCustomerA = (await asA((tx) => createCustomer(tx, { name: 'PT Lain Lagi' }))).id
  customerB = (await asB((tx) => createCustomer(tx, { name: 'PT Beta' }))).id
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenantA, tenantB]))
  await admin.delete(schema.user).where(inArray(schema.user.id, [userId]))
  await app.$client.end()
  await admin.$client.end()
})

describe('projects', () => {
  it('turns an accepted quote into a project with its customer and value', async () => {
    const quote = await acceptedQuote()

    const defaults = await asA((tx) => projectDefaults(tx, { quoteId: quote.id }))
    expect(defaults.quote).toMatchObject({
      number: quote.number,
      customerId: customerA,
      subtotal: '48500000.00',
      total: quote.total,
    })

    // The quote decides the customer, whatever the form sent.
    const created = await asA((tx) =>
      createProject(
        tx,
        project({
          quoteId: quote.id,
          customerId: otherCustomerA,
          name: quote.subject,
          contractValue: defaults.quote?.subtotal,
          taxMode: defaults.taxMode,
        }),
        actor,
      ),
    )
    expect(created).toMatchObject({
      number: `PRJ-${year}-001`,
      status: 'preparation',
      customerId: customerA,
      contractValue: '48500000.00',
      taxMode: 'ppn_dpp_nilai_lain',
      tax: quote.tax,
      total: quote.total,
      quote: { id: quote.id, number: quote.number, status: 'accepted' },
    })
    expect(created.customer.name).toBe('PT Sinar Baja Karawang')
    expect(created.activities).toMatchObject([
      { kind: 'created', toStatus: 'preparation', actorName: 'Project Tester' },
    ])
    expect(created.activities[0]?.note).toBe(`Dari penawaran ${quote.number}`)

    // Termin amounts are shares of the total and add up to it exactly.
    expect(created.terms.map((t) => t.label)).toEqual(['DP', 'Progres', 'Pelunasan', 'Retensi'])
    expect(sumDecimals(created.terms.map((t) => t.amount))).toBe(String(Number(created.total)))

    // The quote links back to its project.
    const linked = await asA((tx) => getQuote(tx, quote.id))
    expect(linked.project).toMatchObject({ id: created.id, number: created.number })
  })

  it('refuses quotes that are not accepted or already have a project', async () => {
    const quote = await acceptedQuote()
    await asA((tx) => createProject(tx, project({ quoteId: quote.id }), actor))
    await expect(
      asA((tx) => createProject(tx, project({ quoteId: quote.id }), actor)),
    ).rejects.toThrow(/sudah jadi proyek PRJ-/)
    await expect(asA((tx) => projectDefaults(tx, { quoteId: quote.id }))).rejects.toThrow(
      /sudah jadi proyek/,
    )

    const draft = await asA((tx) =>
      createQuote(
        tx,
        quoteInput.parse({
          customerId: customerA,
          subject: 'Draft',
          issueDate: todayIn(),
          validUntil: todayIn(),
          taxMode: 'none',
          items: [{ description: 'Rangka', qty: '1', unit: 'ls', unitPrice: '1000' }],
        }),
        { userId },
      ),
    )
    await expect(
      asA((tx) => createProject(tx, project({ quoteId: draft.id }), actor)),
    ).rejects.toThrow('Hanya penawaran yang sudah disetujui yang bisa dijadikan proyek')
  })

  it('creates a project from a PO alone and splits termin to the rupiah', async () => {
    const created = await asA((tx) =>
      createProject(
        tx,
        project({
          contractValue: '1.000.001',
          terms: [
            { label: 'DP', percent: '50' },
            { label: 'Pelunasan', percent: '50' },
          ],
        }),
        actor,
      ),
    )
    expect(created.quote).toBeNull()
    expect(created).toMatchObject({ poNumber: 'PO/2026/0815', tax: '0.00', total: '1000001.00' })
    expect(created.terms.map((t) => t.amount)).toEqual(['500001.00', '500000.00'])
  })

  it('requires termin to add up to 100% and the target after the start', () => {
    const short = projectInput.safeParse({
      ...project(),
      terms: [
        { label: 'DP', percent: '30' },
        { label: 'Pelunasan', percent: '62,5' },
      ],
    })
    expect(short.success).toBe(false)
    expect(short.error?.issues[0]).toMatchObject({
      path: ['terms'],
      message: 'Total termin harus 100% (sekarang 92,5%)',
    })

    const early = projectInput.safeParse({
      ...project(),
      startDate: '2026-12-10',
      targetDate: '2026-12-01',
    })
    expect(early.error?.issues[0]?.path).toEqual(['targetDate'])

    // No schedule at all is fine.
    expect(projectInput.safeParse({ ...project(), terms: [] }).success).toBe(true)
  })

  it('moves between stages and keeps a timeline', async () => {
    const { id } = await asA((tx) => createProject(tx, project(), actor))

    await asA((tx) => setProjectStatus(tx, id, { status: 'fabrication', note: null }, actor))
    await expect(
      asA((tx) => setProjectStatus(tx, id, { status: 'fabrication', note: null }, actor)),
    ).rejects.toThrow('Proyek sudah di tahap Fabrikasi')
    await asA((tx) =>
      setProjectStatus(tx, id, { status: 'cancelled', note: 'Customer batal order' }, actor),
    )
    const reopened = await asA((tx) =>
      setProjectStatus(tx, id, { status: 'fabrication', note: null }, actor),
    )

    expect(reopened.status).toBe('fabrication')
    expect(reopened.activities.map((a) => [a.kind, a.fromStatus, a.toStatus, a.note])).toEqual([
      ['status', 'cancelled', 'fabrication', null],
      ['status', 'fabrication', 'cancelled', 'Customer batal order'],
      ['status', 'preparation', 'fabrication', null],
      ['created', null, 'preparation', null],
    ])

    const active = await asA((tx) => listProjects(tx, { view: 'active' }))
    expect(active.map((p) => p.id)).toContain(id)
    await asA((tx) => setProjectStatus(tx, id, { status: 'closed', note: null }, actor))
    const closed = await asA((tx) => listProjects(tx, { view: 'closed' }))
    expect(closed.map((p) => p.id)).toContain(id)
    const stillActive = await asA((tx) => listProjects(tx, { view: 'active' }))
    expect(stillActive.map((p) => p.id)).not.toContain(id)
  })

  it('updates details and schedule but keeps the customer of a quote', async () => {
    const quote = await acceptedQuote()
    const created = await asA((tx) =>
      createProject(tx, project({ quoteId: quote.id, taxMode: 'ppn_dpp_nilai_lain' }), actor),
    )

    await expect(
      asA((tx) => updateProject(tx, created.id, project({ customerId: otherCustomerA }))),
    ).rejects.toThrow('Pelanggan proyek dari penawaran tidak bisa diganti')

    // A change order raises the value; PPN is worked out again.
    const updated = await asA((tx) =>
      updateProject(
        tx,
        created.id,
        project({
          contractValue: '120.000.000',
          taxMode: 'ppn_dpp_nilai_lain',
          targetDate: '2027-02-28',
          terms: [{ label: 'Lunas', percent: '100' }],
        }),
      ),
    )
    expect(updated).toMatchObject({
      contractValue: '120000000.00',
      taxBase: '110000000.00',
      tax: '13200000.00',
      total: '133200000.00',
      targetDate: '2027-02-28',
      number: created.number,
      quoteId: quote.id,
    })
    expect(updated.terms).toMatchObject([{ label: 'Lunas', amount: '133200000.00' }])
  })

  it('keeps tenants apart', async () => {
    const quote = await acceptedQuote()
    const created = await asA((tx) => createProject(tx, project(), actor))

    await expect(asB((tx) => getProject(tx, created.id))).rejects.toBeInstanceOf(DomainError)
    await expect(
      asB((tx) => createProject(tx, project({ quoteId: quote.id, customerId: customerB }), actor)),
    ).rejects.toThrow('Penawaran tidak ditemukan')
    await expect(
      asB((tx) => createProject(tx, project({ customerId: customerA }), actor)),
    ).rejects.toThrow('Pelanggan tidak ditemukan')

    const own = await asB((tx) => createProject(tx, project({ customerId: customerB }), actor))
    expect(own.number).toBe(`PRJ-${year}-001`)
    expect((await asB((tx) => listProjects(tx, { view: 'all' }))).map((p) => p.id)).toEqual([
      own.id,
    ])
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
