import { randomUUID } from 'node:crypto'
import { createDb } from '@fabrikasi/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ImportError,
  maxSequence,
  oldAppClosingBalance,
  planIjtImport,
} from '../src/ijt-import/plan'
import type { IjtCashEntry, IjtLine, IjtSnapshot } from '../src/ijt-import/source'
import { writeIjtImport } from '../src/ijt-import/write'
import { storage } from '../src/storage'
import { call, cleanup, json, png, signUpWithTenantInfo } from './helpers'

const at = (iso: string) => new Date(iso)
const line = (description: string, qty: string, price: string, discount = '0.00'): IjtLine => {
  const subtotal = ((Number(qty) * Number(price) - Number(discount)) | 0).toFixed(2)
  return { description, quantity: qty, unit: 'lot', unitPrice: price, discount, subtotal }
}
const cash = (
  id: string,
  createdAt: string,
  date: string,
  type: 'CREDIT' | 'DEBIT',
  amount: number,
  balance: number,
  description: string,
  category: string | null,
): IjtCashEntry => ({
  id,
  date,
  description,
  type,
  amount: amount.toFixed(2),
  balance: balance.toFixed(2),
  category,
  createdAt: at(createdAt),
})

const sheet2025 = '2026-06-07T15:45:00Z'
const trial = '2026-06-07T15:40:00Z'
const sheet2026 = '2026-06-07T15:04:00Z'

/** A small IJT database with the quirks found in the real one. */
function fixture(): IjtSnapshot {
  const doc = {
    customerSnapshot: { name: 'x' },
    discountAmount: '0.00',
    createdAt: at('2026-02-01T03:00:00Z'),
    updatedAt: at('2026-02-05T03:00:00Z'),
  }
  return {
    company: {
      name: 'CV. CONTOH JAYA TEKNIK',
      address: 'Jl. Raya 1, Karawang',
      city: 'Karawang',
      phone: 'Budi-0812',
      email: 'info@contoh.test',
      website: null,
      npwp: '01.234.567.8-901.000',
      bankAccounts: [
        { bankName: 'BANK MANDIRI', accountHolder: 'CV Contoh', accountNumber: '1234567' },
      ],
      numberingFormats: {
        quotation: '{####}/QUOTE/CJT/{ROMAN}/{YYYY}',
        invoice: 'INV/{YYYY}/{MM}/{####}',
        receipt: 'KW/{YYYY}/{####}',
        tax_invoice: '{################}',
      },
      signatureName: 'Budi',
      signatureRole: 'Direktur',
      signatureImage: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
    },
    customers: [
      {
        id: 'c1',
        name: 'PT Satu',
        picName: 'Bp. Andi',
        email: '',
        phone: '021-1',
        address: 'Jl. Sudirman 1\r\n',
        city: 'Jakarta',
        npwp: '0013',
        isPkp: true,
        notes: null,
        createdAt: at('2025-01-01T00:00:00Z'),
        deleted: false,
      },
      {
        id: 'c2',
        name: 'PT Dua',
        picName: null,
        email: 'beli@dua.test',
        phone: null,
        address: 'Kawasan Industri, Karawang',
        city: 'KARAWANG',
        npwp: null,
        isPkp: false,
        notes: null,
        createdAt: at('2025-01-02T00:00:00Z'),
        deleted: false,
      },
      {
        id: 'c3',
        name: 'Test',
        picName: null,
        email: null,
        phone: null,
        address: null,
        city: null,
        npwp: null,
        isPkp: false,
        notes: null,
        createdAt: at('2025-01-03T00:00:00Z'),
        deleted: true,
      },
      {
        id: 'c4',
        name: 'PT Lama',
        picName: null,
        email: null,
        phone: null,
        address: null,
        city: null,
        npwp: null,
        isPkp: false,
        notes: null,
        createdAt: at('2025-01-04T00:00:00Z'),
        deleted: true,
      },
    ],
    vendors: [
      {
        id: 'v1',
        name: 'Toko Besi',
        picName: 'Santo',
        email: null,
        phone: '0813',
        address: 'Cikarang',
        city: null,
        notes: null,
        createdAt: at('2025-01-01T00:00:00Z'),
        deleted: false,
      },
      {
        id: 'v2',
        name: 'Lama',
        picName: null,
        email: null,
        phone: null,
        address: null,
        city: null,
        notes: null,
        createdAt: at('2025-01-01T00:00:00Z'),
        deleted: true,
      },
    ],
    quotations: [
      {
        ...doc,
        id: 'q1',
        number: '0001/QUOTE/CJT/I/2026',
        date: '2026-01-10',
        validUntil: '2026-01-24',
        customerId: 'c1',
        subtotal: '1000000.00',
        taxAmount: '110000.00',
        total: '1110000.00',
        notes: '',
        status: 'sent',
        termsConditions: '',
        signatureName: 'Esti',
        items: [line('Kanopi', '1.00', '1000000.00')],
      },
      {
        ...doc,
        id: 'q2',
        number: '0002/QUOTE/CJT/II/2026',
        date: '2026-02-01',
        validUntil: '2026-02-10',
        customerId: 'c2',
        subtotal: '1000000.00',
        taxAmount: '110000.00',
        total: '1110000.00',
        notes: 'Railing tangga',
        status: 'accepted',
        termsConditions: '1. DP 50%',
        signatureName: 'Budi',
        items: [
          line('Railing', '2.00', '500000.00', '100000.00'),
          line('Pasang', '1.00', '100000.00'),
        ],
      },
      {
        ...doc,
        id: 'q3',
        number: '0012/QUOTE/CJT/III/2026',
        date: '2026-03-01',
        validUntil: '2026-03-15',
        customerId: 'c4',
        subtotal: '50000.00',
        taxAmount: '0.00',
        total: '50000.00',
        notes: null,
        status: 'expired',
        termsConditions: '',
        signatureName: null,
        items: [line('Las', '1.00', '50000.00')],
      },
    ],
    invoices: [
      {
        ...doc,
        id: 'i1',
        number: 'INV/2026/02/0001',
        date: '2026-02-06',
        dueDate: '2026-02-20',
        customerId: 'c2',
        quotationId: 'q2',
        subtotal: '1000000.00',
        taxAmount: '110000.00',
        total: '1110000.00',
        paidAmount: '1110000.00',
        notes: '',
        status: 'paid',
        items: [
          line('Railing', '2.00', '500000.00', '100000.00'),
          line('Pasang', '1.00', '100000.00'),
        ],
      },
      {
        ...doc,
        id: 'i2',
        number: 'INV/2026/03/0005',
        date: '2026-03-02',
        dueDate: '2026-03-16',
        customerId: 'c1',
        quotationId: null,
        subtotal: '1000000.00',
        taxAmount: '110000.00',
        total: '1110000.00',
        paidAmount: '1110000.00',
        notes: 'Kanopi carport',
        status: 'paid',
        items: [line('Kanopi', '1.00', '1000000.00')],
      },
      {
        ...doc,
        id: 'i3',
        number: 'INV/2026/03/0006',
        date: '2026-03-03',
        dueDate: '2026-03-01',
        customerId: 'c1',
        quotationId: null,
        subtotal: '200000.00',
        taxAmount: '0.00',
        total: '200000.00',
        paidAmount: '0.00',
        notes: null,
        status: 'draft',
        items: [line('Pagar BRC\nTinggi 1,2 m', '1.00', '200000.00')],
      },
    ],
    payments: [
      {
        id: 'p1',
        invoiceId: 'i1',
        amount: '600000.00',
        paidAt: '2026-02-10',
        method: 'Transfer Bank',
        reference: null,
        notes: null,
        createdAt: at('2026-02-10T03:00:00Z'),
      },
      {
        id: 'p2',
        invoiceId: 'i1',
        amount: '510000.00',
        paidAt: '2026-02-15',
        method: 'Transfer Bank',
        reference: 'TRX-9',
        notes: 'pelunasan',
        createdAt: at('2026-02-15T03:00:00Z'),
      },
      {
        id: 'p3',
        invoiceId: 'i2',
        amount: '500000.00',
        paidAt: '2026-03-10',
        method: 'Tunai',
        reference: null,
        notes: null,
        createdAt: at('2026-03-10T03:00:00Z'),
      },
    ],
    receipts: [
      {
        id: 'r1',
        number: 'KW/2026/0001',
        date: '2026-02-10',
        invoiceId: 'i1',
        customerId: 'c2',
        amount: '600000.00',
        purpose: 'Invoice No. : INV/2026/02/0001',
      },
      {
        id: 'r2',
        number: 'KW/2026/0002',
        date: '2026-02-15',
        invoiceId: null,
        customerId: 'c2',
        amount: '510000.00',
        purpose: 'Invoice No. : INV/2026/02/0001\nSubject : -',
      },
      {
        id: 'r3',
        number: 'KW/2026/0003',
        date: '2026-02-16',
        invoiceId: null,
        customerId: 'c1',
        amount: '999.00',
        purpose: 'lain',
      },
    ],
    cashBook: [
      // 2024–2025 sheet, opening 1.000.000. Same-day rows chain b then a, though ids sort a first.
      cash(
        'cb-a',
        sheet2025,
        '2025-01-02',
        'CREDIT',
        500000,
        1400000,
        'Pembayaran dari PT Satu',
        'lain',
      ),
      cash('cb-b', sheet2025, '2025-01-02', 'DEBIT', 100000, 900000, 'Kasbon Idin', 'gaji'),
      cash('cb-c', sheet2025, '2025-01-05', 'DEBIT', 50000, 1350000, 'Sewa gudang', 'sewa'),
      // The same first row from a trial import a few minutes earlier.
      cash('cb-t', trial, '2025-01-02', 'DEBIT', 100000, 900000, 'Kasbon Idin', 'gaji'),
      // 2026 sheet starts from 300.000, not 1.350.000.
      cash('cb-d', sheet2026, '2026-01-03', 'DEBIT', 20000, 280000, 'Makan siang', 'makan'),
      cash('cb-e', sheet2026, '2026-01-04', 'DEBIT', 30000, 250000, 'Entah', 'aneh'),
      cash('cb-f', sheet2026, '2026-01-04', 'CREDIT', 10000, 260000, 'Uang masuk Nakano', null),
    ],
    expenses: { count: 5, total: '300000.00' },
    otherTables: { products: 2, delivery_orders: 0, assets: 1 },
    users: [{ name: 'Admin', email: 'admin@contoh.test', role: 'admin', active: true }],
  }
}

describe('IJT import plan', () => {
  const plan = planIjtImport(fixture())
  const note = (text: string) => plan.notes.find((n) => n.includes(text))

  it('rebuilds the cash book so every balance matches the old app', () => {
    expect(plan.cash.openingBalance).toBe('1000000.00')
    expect(plan.cash.closingBalance).toBe('260000.00')
    let running = 1_000_000
    const balances = plan.cash.entries.map((e) => {
      running += (e.direction === 'in' ? 1 : -1) * Number(e.amount)
      return running
    })
    expect(balances).toEqual([900000, 1400000, 1350000, 300000, 280000, 250000, 260000])

    const adjustment = plan.cash.entries[3]
    expect(adjustment).toMatchObject({
      adjustment: true,
      direction: 'out',
      amount: '1050000.00',
      date: '2026-01-03',
      category: 'Penyesuaian saldo',
    })
    expect(plan.cash.entries.filter((e) => e.adjustment)).toHaveLength(1)
    expect(note('loncat pada 2026-01-03')).toBeTruthy()
    // Created-at keeps the order within a day for the ledger.
    const stamps = plan.cash.entries.map((e) => e.createdAt.getTime())
    expect([...stamps].sort((a, b) => a - b)).toEqual(stamps)
  })

  it('drops the trial import’s repeat and keeps the main sheet’s copy', () => {
    expect(plan.cash.entries.filter((e) => e.description === 'Kasbon Idin')).toHaveLength(1)
    expect(note('1 baris buku kas dobel')).toContain('Kasbon Idin')
    expect(plan.leftBehind).toContainEqual(
      expect.objectContaining({ what: 'Baris buku kas dobel', count: 1 }),
    )
  })

  it('maps old expense categories and guesses money-in ones', () => {
    const category = (d: string) => plan.cash.entries.find((e) => e.description === d)?.category
    expect(category('Kasbon Idin')).toBe('Upah & gaji')
    expect(category('Sewa gudang')).toBe('Sewa tempat')
    expect(category('Makan siang')).toBe('Konsumsi')
    expect(category('Entah')).toBe('Lain-lain')
    expect(category('Pembayaran dari PT Satu')).toBe('Pembayaran pelanggan')
    expect(category('Uang masuk Nakano')).toBe('Lain-lain')
    expect(note('tidak dikenal, masuk Lain-lain: aneh')).toBeTruthy()
  })

  it('works out the old app’s current balance on its own', () => {
    expect(oldAppClosingBalance(fixture().cashBook)).toBe(260000n * 100n)
    expect(plan.expected.cashClosing).toBe('260000.00')
    expect(plan.expected.cashEntries).toBe(6)
  })

  it('keeps customers used by documents, drops deleted unused ones', () => {
    expect(plan.customers.map((c) => c.name)).toEqual(['PT Satu', 'PT Dua', 'PT Lama'])
    expect(plan.customers[0]).toMatchObject({
      address: 'Jl. Sudirman 1, Jakarta',
      email: null,
      contactName: 'Bp. Andi',
      pkp: true,
    })
    expect(plan.customers[1]?.address).toBe('Kawasan Industri, Karawang')
    expect(note('sudah dihapus tapi masih dipakai')).toContain('PT Lama')
    expect(plan.vendors.map((v) => v.name)).toEqual(['Toko Besi'])
  })

  it('maps quotes the way the old app printed them', () => {
    const [q1, q2, q3] = plan.quotes
    expect(q1).toMatchObject({
      baseNumber: '0001/QUOTE/CJT/I/2026',
      subject: 'PENAWARAN HARGA',
      status: 'sent',
      taxMode: 'ppn',
      taxRate: '11.00',
      attention: 'Bp. Andi',
    })
    expect(q1?.snapshot).toEqual({
      name: 'PT Satu',
      phone: '021-1',
      email: null,
      address: 'Jl. Sudirman 1, Jakarta',
      npwp: '0013',
      pkp: true,
    })
    expect(q2).toMatchObject({
      subject: 'Railing tangga',
      status: 'accepted',
      subtotal: '1000000.00',
      discount: '100000.00',
      total: '1110000.00',
      terms: '1. DP 50%',
    })
    expect(q2?.decidedAt).toEqual(at('2026-02-05T03:00:00Z'))
    expect(q3).toMatchObject({ status: 'sent', taxMode: 'none', total: '50000.00' })
    expect(note('1 penawaran lama ditandatangani Esti')).toContain('(Budi)')
  })

  it('maps invoices, their status following the payments', () => {
    const [i1, i2, i3] = plan.invoices
    expect(i1).toMatchObject({
      status: 'paid',
      paidAmount: '1110000.00',
      paidAt: '2026-02-15',
      subject: 'Railing tangga',
      quoteKey: 'q2',
      notes: null,
    })
    expect(i2).toMatchObject({
      status: 'partial',
      paidAmount: '500000.00',
      paidAt: null,
      subject: 'Kanopi carport',
      notes: 'Kanopi carport',
    })
    expect(note('INV/2026/03/0005: status "paid" jadi "partial"')).toBeTruthy()
    expect(note('INV/2026/03/0005: kolom terbayar')).toBeTruthy()
    expect(i3).toMatchObject({
      status: 'draft',
      subject: 'Pagar BRC',
      dueDate: '2026-03-03',
      sentAt: null,
    })
  })

  it('matches payments to the old kwitansi and numbers the rest', () => {
    expect(plan.payments.map((p) => [p.receiptNumber, p.receiptFrom])).toEqual([
      ['KW/2026/0001', 'ijt'],
      ['KW/2026/0002', 'ijt'],
      ['KW/2026/0004', 'new'],
    ])
    expect(plan.payments[1]?.reference).toBe('Transfer Bank · TRX-9')
    expect(note('Kwitansi KW/2026/0003')).toBeTruthy()
    expect(plan.numberFormats).toEqual([
      { docType: 'quote', format: '{####}/QUOTE/CJT/{ROMAN}/{YYYY}', lastValue: 12 },
      { docType: 'invoice', format: 'INV/{YYYY}/{MM}/{####}', lastValue: 6 },
      { docType: 'receipt', format: 'KW/{YYYY}/{####}', lastValue: 4 },
    ])
  })

  it('fills settings from the company row and lists what stays behind', () => {
    expect(plan.settings).toMatchObject({
      companyAddress: 'Jl. Raya 1, Karawang',
      companyContact: 'Budi-0812',
      bankName: 'BANK MANDIRI',
      bankAccountName: 'CV Contoh',
      bankAccountNumber: '1234567',
      signerName: 'Budi',
      documentCity: 'Karawang',
    })
    expect(plan.settings.companyWebsite).toBeUndefined()
    expect(plan.signature?.contentType).toBe('image/png')
    expect(plan.leftBehind.map((l) => l.what)).toEqual(
      expect.arrayContaining([
        'Customer terhapus',
        'Vendor terhapus',
        'Biaya operasional',
        'Kwitansi',
        'Produk',
        'Aset & alat',
      ]),
    )
    expect(plan.leftBehind.map((l) => l.what)).not.toContain('Surat jalan')
  })

  it('refuses data that doesn’t add up', () => {
    const over = fixture()
    over.payments.push({
      id: 'p9',
      invoiceId: 'i1',
      amount: '900000.00',
      paidAt: '2026-02-20',
      method: 'Tunai',
      reference: null,
      notes: null,
      createdAt: at('2026-02-20T03:00:00Z'),
    })
    expect(() => planIjtImport(over)).toThrow(ImportError)
    const broken = fixture()
    broken.quotations = broken.quotations.map((q, i) => (i === 0 ? { ...q, total: '1.00' } : q))
    expect(() => planIjtImport(broken)).toThrow(/tidak sama dengan subtotal/)
  })

  it('reads running numbers the way the old app did', () => {
    expect(
      maxSequence(
        ['0009/QUOTE/IJT/XII/2025', '0017/QUOTE/IJT/III/2026', 'lain'],
        '{####}/QUOTE/IJT/{ROMAN}/{YYYY}',
      ),
    ).toBe(17)
    expect(maxSequence(['INV/2026/07/0007', 'INV/2026/04/0012'], 'INV/{YYYY}/{MM}/{####}')).toBe(12)
  })
})

describe('IJT import into a tenant', () => {
  const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
  let owner = { cookie: '', orgId: '' }

  beforeAll(async () => {
    owner = await signUpWithTenantInfo('ijtimport')
  })
  afterAll(async () => {
    await admin.$client.end()
    await cleanup()
  })

  it('a trial run reconciles and keeps nothing', async () => {
    const result = await writeIjtImport(admin, owner.orgId, planIjtImport(fixture()))
    expect(result.committed).toBe(false)
    expect(result.checks.every((c) => c.ok)).toBe(true)
    expect(await json<unknown[]>(call('/api/quotes', { cookie: owner.cookie }))).toEqual([])
    expect(await json<unknown[]>(call('/api/customers', { cookie: owner.cookie }))).toEqual([])
  })

  it('commits a reconciled tenant the app can use', async () => {
    const plan = planIjtImport(fixture())
    const id = randomUUID()
    const storageKey = `${owner.orgId}/${id}.png`
    await storage.put(storageKey, new Uint8Array(png), 'image/png')
    const result = await writeIjtImport(admin, owner.orgId, plan, {
      commit: true,
      stored: [
        {
          id,
          kind: 'signature',
          name: 'ttd.png',
          contentType: 'image/png',
          size: png.length,
          storageKey,
        },
      ],
    })
    expect(result.checks.filter((c) => !c.ok)).toEqual([])
    expect(result.filesAttached).toEqual(['signature'])

    const quotes = await json<{ number: string; subject: string; status: string }[]>(
      call('/api/quotes', { cookie: owner.cookie }),
    )
    expect(quotes).toHaveLength(3)
    expect(quotes.find((q) => q.number === '0002/QUOTE/CJT/II/2026')).toMatchObject({
      subject: 'Railing tangga',
      status: 'accepted',
    })

    const { rows } = await json<{ rows: { id: string; number: string }[] }>(
      call('/api/invoices', { cookie: owner.cookie }),
    )
    const detail = async (number: string) =>
      json<{ status: string; payments: { receiptNumber: string; amount: string }[] }>(
        call(`/api/invoices/${rows.find((r) => r.number === number)?.id}`, {
          cookie: owner.cookie,
        }),
      )
    const paid = await detail('INV/2026/02/0001')
    expect(paid.status).toBe('paid')
    expect(paid.payments.map((p) => p.receiptNumber).sort()).toEqual([
      'KW/2026/0001',
      'KW/2026/0002',
    ])
    expect((await detail('INV/2026/03/0005')).status).toBe('partial')

    const accounts = await json<
      { name: string; archived: boolean; balance: string; openingBalance: string }[]
    >(call('/api/cash/accounts', { cookie: owner.cookie }))
    expect(accounts.find((a) => a.name === 'Buku kas')).toMatchObject({
      archived: false,
      openingBalance: '1000000.00',
      balance: '260000.00',
    })
    expect(accounts.find((a) => a.name === 'Arsip pembayaran invoice IJT')).toMatchObject({
      archived: true,
      balance: '1610000.00',
    })
    const dashboard = await json<{ cash: { balance: string } }>(
      call('/api/dashboard', { cookie: owner.cookie }),
    )
    expect(dashboard.cash.balance).toBe('260000.00')

    const settings = await json<{
      company: { address: string; signerName: string; signatureFileId: string | null }
      documents: {
        quoteNumberFormat: string
        quoteNextNumber: number
        invoiceNextNumber: number
        receiptNextNumber: number
      }
    }>(call('/api/settings', { cookie: owner.cookie }))
    expect(settings.company).toMatchObject({
      address: 'Jl. Raya 1, Karawang',
      signerName: 'Budi',
      signatureFileId: id,
    })
    expect(settings.documents).toMatchObject({
      quoteNumberFormat: '{####}/QUOTE/CJT/{ROMAN}/{YYYY}',
      quoteNextNumber: 13,
      invoiceNextNumber: 7,
      receiptNextNumber: 5,
    })

    // One entry for the whole import, none per row.
    const log = await json<{
      rows: { entity: string; label: string | null; changes: Record<string, number> }[]
    }>(call('/api/audit', { cookie: owner.cookie }))
    const imports = log.rows.filter((r) => r.entity === 'data_import')
    expect(imports).toHaveLength(1)
    expect(imports[0]?.changes).toMatchObject({
      customers: 3,
      quotes: 3,
      invoices: 3,
      payments: 3,
      cash_transactions: 7,
    })
    expect(
      log.rows.filter((r) =>
        ['quotes', 'invoices', 'customers', 'cash_transactions'].includes(r.entity),
      ),
    ).toEqual([])
  })

  it('refuses a tenant that already has data, and leaves other tenants alone', async () => {
    await expect(
      writeIjtImport(admin, owner.orgId, planIjtImport(fixture()), { commit: true }),
    ).rejects.toThrow(/sudah berisi data/)
    const other = await signUpWithTenantInfo('ijtother')
    expect(await json<unknown[]>(call('/api/customers', { cookie: other.cookie }))).toEqual([])
    expect(await json<unknown[]>(call('/api/quotes', { cookie: other.cookie }))).toEqual([])
  })
})
