// Invoices against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  addDays,
  agingBucket,
  amountInWords,
  createCustomer,
  createInvoice,
  createInvoiceReminders,
  createProject,
  createQuote,
  DomainError,
  deleteInvoice,
  deleteInvoicePayment,
  displayInvoiceStatus,
  getInvoice,
  getProject,
  invoiceAging,
  invoiceDefaults,
  invoiceInput,
  invoicePaymentInput,
  listCashAccounts,
  listCashTransactions,
  listInvoices,
  paymentDefaults,
  projectBilling,
  projectInput,
  quoteInput,
  recordInvoicePayment,
  retentionSummary,
  setInvoiceStatus,
  setTaxInvoice,
  terbilang,
  todayIn,
  transitionQuote,
  updateInvoice,
  updateProject,
  waPhone,
  withholdingBase,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenantA = `inv-a-${run}`
const tenantB = `inv-b-${run}`
const userId = `inv-user-${run}`
const actor = { userId, name: 'Admin Keuangan' }

const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantA, fn)
const asB = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantB, fn)

let customerId = ''
let projectId = ''
let account = ''
const today = todayIn()
const year = today.slice(0, 4)
const month = today.slice(5, 7)

async function rejects(promise: Promise<unknown>, message: RegExp) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(DomainError)
  expect((error as Error).message).toMatch(message)
}

/** Defaults for a form, parsed the way the web app submits them. */
async function fromDefaults(query: Parameters<typeof invoiceDefaults>[1]) {
  const defaults = await asA((tx) => invoiceDefaults(tx, query))
  return invoiceInput.parse(defaults.values)
}

const payment = (overrides: Record<string, unknown> = {}) =>
  invoicePaymentInput.parse({ date: today, accountId: account, amount: '0', ...overrides })

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenantA, name: 'CV Invoice Alpha', slug: tenantA },
    { id: tenantB, name: 'CV Invoice Beta', slug: tenantB },
  ])
  await admin.insert(schema.user).values({ id: userId, name: 'Admin', email: `${userId}@x.test` })
  const customer = await asA((tx) =>
    createCustomer(tx, { name: 'PT Sinar Baja', phone: '0812-3456-789' }),
  )
  customerId = customer.id
  const project = await asA((tx) =>
    createProject(
      tx,
      projectInput.parse({
        name: 'Ducting exhaust',
        customerId,
        contractValue: '100.000.000',
        taxMode: 'ppn_dpp_nilai_lain',
        retentionPercent: '5',
        terms: [
          { label: 'DP', percent: '30' },
          { label: 'Progres', percent: '40' },
          { label: 'Pelunasan', percent: '30', note: 'setelah BAST' },
        ],
      }),
      actor,
    ),
  )
  projectId = project.id
  const accounts = await asA((tx) => listCashAccounts(tx))
  account = accounts[0]?.id ?? ''
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenantA, tenantB]))
  await admin.delete(schema.user).where(eq(schema.user.id, userId))
  await app.$client.end()
  await admin.$client.end()
})

describe('invoice rules', () => {
  it('spells amounts for the kwitansi', () => {
    expect(terbilang(0)).toBe('Nol rupiah')
    expect(terbilang(11)).toBe('Sebelas rupiah')
    expect(terbilang(115)).toBe('Seratus lima belas rupiah')
    expect(terbilang(1000)).toBe('Seribu rupiah')
    expect(terbilang('1250000.00')).toBe('Satu juta dua ratus lima puluh ribu rupiah')
    expect(terbilang(21_500_750)).toBe(
      'Dua puluh satu juta lima ratus ribu tujuh ratus lima puluh rupiah',
    )
    expect(terbilang(1_001_000_000)).toBe('Satu miliar satu juta rupiah')
  })

  it('spells amounts in English for English documents', () => {
    expect(amountInWords(0)).toBe('Zero rupiah')
    expect(amountInWords(11)).toBe('Eleven rupiah')
    expect(amountInWords(115)).toBe('One hundred fifteen rupiah')
    expect(amountInWords(1000)).toBe('One thousand rupiah')
    expect(amountInWords('1250000.00')).toBe('One million two hundred fifty thousand rupiah')
    expect(amountInWords(51_765_960)).toBe(
      'Fifty-one million seven hundred sixty-five thousand nine hundred sixty rupiah',
    )
    expect(amountInWords(1_001_000_000)).toBe('One billion one million rupiah')
  })

  it('ages open invoices by days past due', () => {
    expect(agingBucket('2026-12-08', '2026-12-08')).toBe('current')
    expect(agingBucket('2026-12-07', '2026-12-08')).toBe('d1_30')
    expect(agingBucket('2026-11-08', '2026-12-08')).toBe('d1_30')
    expect(agingBucket('2026-11-07', '2026-12-08')).toBe('d31_60')
    expect(agingBucket('2026-09-08', '2026-12-08')).toBe('d90_plus')
    expect(displayInvoiceStatus({ status: 'sent', dueDate: '2026-12-01' }, '2026-12-08')).toBe(
      'overdue',
    )
    expect(displayInvoiceStatus({ status: 'paid', dueDate: '2026-12-01' }, '2026-12-08')).toBe(
      'paid',
    )
  })

  it('works out the withholding base and WhatsApp numbers', () => {
    expect(withholdingBase('33300000', { subtotal: '30000000.00', total: '33300000.00' })).toBe(
      '30000000.00',
    )
    expect(waPhone('0812-3456-789')).toBe('628123456789')
    expect(waPhone('+62 812 3456 789')).toBe('628123456789')
    expect(waPhone('12')).toBeNull()
  })
})

describe('termin invoices', () => {
  let dpId = ''

  it('bills a termin with PPN and holds back retention', async () => {
    const project = await asA((tx) => getProject(tx, projectId))
    const dp = project.terms[0]
    if (!dp) throw new Error('no termin')
    const data = await fromDefaults({ term: dp.id })
    expect(data.items[0]).toMatchObject({ description: 'DP 30%', unitPrice: '30000000' })
    expect(data.retentionPercent).toBe('5')

    const invoice = await asA((tx) => createInvoice(tx, data, actor))
    dpId = invoice.id
    expect(invoice).toMatchObject({
      kind: 'term',
      status: 'draft',
      number: `INV/${year}/${month}/0001`,
      subtotal: '30000000.00',
      taxBase: '27500000.00',
      taxRate: '12.00',
      tax: '3300000.00',
      total: '33300000.00',
      retention: '1500000.00',
      amountDue: '31800000.00',
      balance: '31800000.00',
      project: { number: project.number },
      term: { label: 'DP' },
    })

    await rejects(fromDefaults({ term: dp.id }), /sudah ditagih di invoice INV/)
    await rejects(
      asA((tx) => createInvoice(tx, data, actor)),
      /sudah ditagih di invoice INV/,
    )
  })

  it('uses the PPN rate in force on the issue date', async () => {
    const project = await asA((tx) => getProject(tx, projectId))
    const progres = project.terms[1]
    if (!progres) throw new Error('no termin')
    const data = await fromDefaults({ term: progres.id })
    const invoice = await asA((tx) =>
      createInvoice(tx, { ...data, issueDate: '2024-06-03', dueDate: '2024-07-03' }, actor),
    )
    expect(invoice.taxRate).toBe('11.00')
    expect(invoice.displayStatus).toBe('draft')
    // A draft can be thrown away, which frees the termin again.
    await asA((tx) => deleteInvoice(tx, invoice.id))
    await fromDefaults({ term: progres.id })
  })

  it('records partial payments with PPh 23 as cash in, then settles', async () => {
    await asA((tx) => setInvoiceStatus(tx, dpId, { action: 'send' }))
    const defaults = await asA((tx) => paymentDefaults(tx, dpId))
    expect(defaults.rates.pph23).toMatchObject({ rate: '2.00' })
    // No SBU qualification yet, so no PPh 4(2) rate to suggest.
    expect(defaults.rates.pph4_2).toBeNull()

    const first = await asA((tx) =>
      recordInvoicePayment(
        tx,
        dpId,
        payment({
          amount: '15.000.000',
          withholdingKind: 'pph23',
          withholdingRate: '2',
          withholdingBase: '15.000.000',
          withholdingAmount: '300.000',
          reference: 'TRF 001',
        }),
        actor,
      ),
    )
    expect(first.status).toBe('partial')
    expect(first.paidAmount).toBe('15300000.00')
    expect(first.balance).toBe('16500000.00')
    expect(first.payments[0]).toMatchObject({
      receiptNumber: `KW/${year}/0001`,
      settled: '15300000.00',
      terbilang: 'Lima belas juta tiga ratus ribu rupiah',
      needsEMeterai: true,
      withholdingKind: 'pph23',
    })

    const book = await asA((tx) => listCashTransactions(tx, { account }, {}))
    const cashIn = book.rows.find((r) => r.description.includes(first.number))
    expect(cashIn).toMatchObject({
      direction: 'in',
      amount: '15000000.00',
      source: 'invoice_payment',
      category: { name: 'Pembayaran pelanggan' },
      project: { id: projectId },
    })

    await rejects(
      asA((tx) => recordInvoicePayment(tx, dpId, payment({ amount: '16.500.001' }), actor)),
      /melebihi sisa tagihan Rp 16\.500\.000/,
    )
    await rejects(
      asA((tx) =>
        updateInvoice(
          tx,
          dpId,
          invoiceInput.parse({
            kind: 'term',
            customerId,
            termId: randomUUID(),
            subject: first.subject,
            issueDate: first.issueDate,
            dueDate: first.dueDate,
            taxMode: first.taxMode,
            items: [{ description: 'DP 30%', qty: '1', unit: 'ls', unitPrice: '30.000.000' }],
          }),
        ),
      ),
      /sudah dibayar tidak bisa diubah/,
    )
    await rejects(
      asA((tx) => setInvoiceStatus(tx, dpId, { action: 'cancel' })),
      /Hapus pembayarannya dulu/,
    )

    const paid = await asA((tx) =>
      recordInvoicePayment(tx, dpId, payment({ amount: '16.500.000' }), actor),
    )
    expect(paid).toMatchObject({ status: 'paid', balance: '0.00', paidAt: today })
    expect(paid.payments.map((p) => p.receiptNumber)).toEqual([
      `KW/${year}/0001`,
      `KW/${year}/0002`,
    ])
    await rejects(
      asA((tx) => recordInvoicePayment(tx, dpId, payment({ amount: '1' }), actor)),
      /sudah lunas/,
    )

    // Removing the last payment reopens the invoice and takes the cash back out.
    const second = paid.payments[1]
    if (!second) throw new Error('no payment')
    const reopened = await asA((tx) => deleteInvoicePayment(tx, dpId, second.id))
    expect(reopened).toMatchObject({ status: 'partial', balance: '16500000.00', paidAt: null })
    const after = await asA((tx) => listCashTransactions(tx, { account }, {}))
    expect(after.rows.filter((r) => r.source === 'invoice_payment')).toHaveLength(1)
  })

  it('keeps an invoiced termin when the schedule is edited', async () => {
    const project = await asA((tx) => getProject(tx, projectId))
    const base = {
      name: project.name,
      customerId,
      contractValue: project.contractValue,
      taxMode: project.taxMode,
      retentionPercent: project.retentionPercent,
    }
    const terms = project.terms.map((t) => ({ id: t.id, label: t.label, percent: t.percent }))
    await rejects(
      asA((tx) =>
        updateProject(
          tx,
          projectId,
          projectInput.parse({
            ...base,
            terms: [{ label: 'Lunas', percent: '100' }],
          }),
        ),
      ),
      /Termin "DP" sudah ditagih/,
    )
    // Renaming keeps the id, so the invoice stays linked.
    const renamed = await asA((tx) =>
      updateProject(
        tx,
        projectId,
        projectInput.parse({
          ...base,
          terms: terms.map((t, i) => (i === 0 ? { ...t, label: 'Uang muka' } : t)),
        }),
      ),
    )
    expect(renamed.terms[0]?.id).toBe(project.terms[0]?.id)
    const invoice = await asA((tx) => getInvoice(tx, dpId))
    expect(invoice.term?.label).toBe('Uang muka')
  })

  it('bills the retention held back, without PPN, up to what is left', async () => {
    expect(await asA((tx) => retentionSummary(tx, projectId))).toEqual({
      held: '1500000.00',
      billed: '0.00',
      outstanding: '1500000.00',
    })
    const data = await fromDefaults({ retention: projectId })
    expect(data).toMatchObject({ kind: 'retention', taxMode: 'none' })
    expect(data.items[0]?.unitPrice).toBe('1500000')

    await rejects(
      asA((tx) =>
        createInvoice(
          tx,
          { ...data, items: data.items.map((i) => ({ ...i, unitPrice: '1500001' })) },
          actor,
        ),
      ),
      /tinggal Rp 1\.500\.000/,
    )
    const invoice = await asA((tx) => createInvoice(tx, data, actor))
    expect(invoice).toMatchObject({ tax: '0.00', total: '1500000.00', retention: '0.00' })
    await rejects(fromDefaults({ retention: projectId }), /Tidak ada retensi/)

    const billing = await asA((tx) => projectBilling(tx, projectId))
    expect(billing.retention.outstanding).toBe('0.00')
    // The retention invoice bills part of the DP invoice's total again: not added twice.
    expect(billing.billed).toBe('33300000.00')
    expect(billing.terms.map((t) => t.invoice?.number ?? null)).toEqual([
      `INV/${year}/${month}/0001`,
      null,
      null,
    ])
  })
})

describe('retention held back', () => {
  it('counts only termin invoices that went out, and keeps them while their retention is billed', async () => {
    const project = await asA((tx) =>
      createProject(
        tx,
        projectInput.parse({
          name: 'Kanopi gudang',
          customerId,
          contractValue: '40.000.000',
          taxMode: 'ppn',
          retentionPercent: '5',
          terms: [{ label: 'Lunas', percent: '100' }],
        }),
        actor,
      ),
    )
    const term = project.terms[0]
    if (!term) throw new Error('no termin')
    const data = await fromDefaults({ term: term.id })
    const draft = await asA((tx) => createInvoice(tx, data, actor))
    expect(draft.retention).toBe('2000000.00')
    // A draft holds nothing back yet: no retention to bill.
    expect((await asA((tx) => retentionSummary(tx, project.id))).held).toBe('0.00')
    await rejects(fromDefaults({ retention: project.id }), /Tidak ada retensi/)

    await asA((tx) => setInvoiceStatus(tx, draft.id, { action: 'send' }))
    const retention = await asA(async (tx) =>
      createInvoice(tx, await fromDefaults({ retention: project.id }), actor),
    )
    expect(retention.total).toBe('2000000.00')

    // The termin invoice can't go, or shrink its retention, while that is billed.
    await rejects(
      asA((tx) => setInvoiceStatus(tx, draft.id, { action: 'cancel' })),
      /Batalkan invoice retensinya dulu/,
    )
    await rejects(
      asA((tx) => updateInvoice(tx, draft.id, { ...data, retentionPercent: '2' })),
      /Batalkan invoice retensinya dulu/,
    )
    await asA((tx) => setInvoiceStatus(tx, retention.id, { action: 'cancel' }))
    const cancelled = await asA((tx) => setInvoiceStatus(tx, draft.id, { action: 'cancel' }))
    expect(cancelled.status).toBe('cancelled')
  })
})

describe('invoices with a faktur pajak', () => {
  it('refuses changing the buyer or amounts once the faktur exists', async () => {
    const quote = await asA((tx) =>
      createQuote(
        tx,
        quoteInput.parse({
          customerId,
          subject: 'Pagar hollow',
          issueDate: today,
          validUntil: addDays(today, 14),
          taxMode: 'ppn_dpp_nilai_lain',
          items: [{ description: 'Pagar', qty: '10', unit: 'm', unitPrice: '450.000' }],
        }),
        { userId },
      ),
    )
    await asA((tx) => transitionQuote(tx, quote.id, 'send', actor))
    await asA((tx) => transitionQuote(tx, quote.id, 'accept', actor))
    const data = await fromDefaults({ quote: quote.id })
    const invoice = await asA((tx) => createInvoice(tx, data, actor))
    await asA((tx) => setInvoiceStatus(tx, invoice.id, { action: 'send' }))
    await asA((tx) =>
      setTaxInvoice(tx, invoice.id, { taxInvoiceNumber: '04002600000001', taxInvoiceDate: null }),
    )
    const pricier = {
      ...data,
      items: data.items.map((i) => ({ ...i, unitPrice: '500000' })),
    }
    await rejects(
      asA((tx) => updateInvoice(tx, invoice.id, pricier)),
      /Faktur pajak 04002600000001 sudah terbit/,
    )
    // Text that isn't on the faktur can still change.
    const renamed = await asA((tx) =>
      updateInvoice(tx, invoice.id, { ...data, subject: 'Pagar hollow depan' }),
    )
    expect(renamed.subject).toBe('Pagar hollow depan')

    // Once the faktur is cancelled in Coretax and the NSFP cleared, the amounts are free again.
    await asA((tx) =>
      setTaxInvoice(tx, invoice.id, { taxInvoiceNumber: null, taxInvoiceDate: null }),
    )
    const changed = await asA((tx) => updateInvoice(tx, invoice.id, pricier))
    expect(changed.subtotal).toBe('5000000.00')
    await asA((tx) => setInvoiceStatus(tx, invoice.id, { action: 'cancel' }))
  })
})

describe('other invoices', () => {
  it('bills an accepted quote once, but not one that became a project', async () => {
    const quote = await asA((tx) =>
      createQuote(
        tx,
        quoteInput.parse({
          customerId,
          subject: 'Meja stainless',
          issueDate: today,
          validUntil: today,
          taxMode: 'none',
          items: [{ description: 'Meja SS304', qty: '2', unit: 'unit', unitPrice: '3.500.000' }],
        }),
        { userId },
      ),
    )
    await asA((tx) => transitionQuote(tx, quote.id, 'send', actor))
    await asA((tx) => transitionQuote(tx, quote.id, 'accept', actor))
    const data = await fromDefaults({ quote: quote.id })
    expect(data.items).toHaveLength(1)
    const invoice = await asA((tx) => createInvoice(tx, data, actor))
    expect(invoice).toMatchObject({ total: '7000000.00', quote: { id: quote.id } })
    await rejects(fromDefaults({ quote: quote.id }), /sudah ditagih/)

    // Cancelling frees the quote for a new invoice.
    await asA((tx) => setInvoiceStatus(tx, invoice.id, { action: 'cancel', reason: 'Salah harga' }))
    await fromDefaults({ quote: quote.id })
  })

  it('lists overdue invoices, ages them and reminds once a week', async () => {
    const data = invoiceInput.parse({
      kind: 'regular',
      customerId,
      subject: 'Perbaikan pagar',
      issueDate: addDays(today, -45),
      dueDate: addDays(today, -40),
      taxMode: 'ppn',
      items: [{ description: 'Las ulang pagar', qty: '1', unit: 'ls', unitPrice: '2.000.000' }],
    })
    const invoice = await asA((tx) => createInvoice(tx, data, actor))
    await asA((tx) => setInvoiceStatus(tx, invoice.id, { action: 'send' }))

    const overdue = await asA((tx) => listInvoices(tx, { view: 'overdue' }))
    expect(overdue.rows.map((r) => r.number)).toEqual([invoice.number])
    expect(overdue.rows[0]).toMatchObject({ displayStatus: 'overdue', daysOverdue: 40 })
    expect(overdue.summary.buckets.d31_60).toEqual({ amount: '2240000.00', count: 1 })

    const aging = await asA((tx) => invoiceAging(tx))
    expect(aging.customers[0]?.customerName).toBe('PT Sinar Baja')
    expect(aging.buckets.d31_60.amount).toBe('2240000.00')

    const reminders = await asA((tx) => createInvoiceReminders(tx, today))
    expect(reminders.map((r) => [r.kind, r.number])).toContainEqual([
      'invoice_overdue',
      invoice.number,
    ])
    expect(await asA((tx) => createInvoiceReminders(tx, today))).toEqual([])
    // A week later it is reminded again.
    const later = await asA((tx) => createInvoiceReminders(tx, addDays(today, 7)))
    expect(later.map((r) => r.number)).toContain(invoice.number)

    const withFaktur = await asA((tx) =>
      setTaxInvoice(tx, invoice.id, {
        taxInvoiceNumber: '04002600123456789',
        taxInvoiceDate: null,
      }),
    )
    expect(withFaktur).toMatchObject({
      taxInvoiceNumber: '04002600123456789',
      taxInvoiceDate: data.issueDate,
    })
    expect(withFaktur.reminder?.phone).toBe('628123456789')
    expect(withFaktur.reminder?.text).toContain('telah jatuh tempo')
  })

  it('keeps invoices inside their tenant', async () => {
    const list = await asB((tx) => listInvoices(tx, { view: 'all' }))
    expect(list.rows).toEqual([])
    await rejects(
      asB((tx) => getInvoice(tx, randomUUID())),
      /tidak ditemukan/,
    )
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
