// Kas & biaya against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  type Cell,
  cashAccountInput,
  cashImportInput,
  cashTransactionInput,
  cashTransferInput,
  cellAmount,
  cellDate,
  createCashAccount,
  createCashTransaction,
  createCashTransfer,
  createCustomer,
  createProject,
  DomainError,
  deleteCashCategory,
  deleteCashTransaction,
  detectLayout,
  guessCategoryName,
  importCashTransactions,
  isOwnRecentProjectCost,
  listCashAccounts,
  listCashCategories,
  listCashImports,
  listCashTransactions,
  parseCashSheet,
  projectCashSummary,
  projectInput,
  undoCashImport,
  updateCashAccount,
  updateCashTransaction,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenantA = `cash-a-${run}`
const tenantB = `cash-b-${run}`
const userId = `cash-user-${run}`
const fieldUserId = `cash-field-${run}`
const actor = { userId }

const asA = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantA, fn)
const asB = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenantB, fn)

let pettyCash = ''
let bank = ''
let projectId = ''
const category: Record<string, string> = {}

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenantA, name: 'CV Kas Alpha', slug: tenantA },
    { id: tenantB, name: 'CV Kas Beta', slug: tenantB },
  ])
  await admin.insert(schema.user).values([
    { id: userId, name: 'Kasir', email: `${userId}@example.test` },
    { id: fieldUserId, name: 'Mandor', email: `${fieldUserId}@example.test` },
  ])
  const customer = await asA((tx) => createCustomer(tx, { name: 'PT Kas' }))
  const project = await asA((tx) =>
    createProject(
      tx,
      projectInput.parse({
        name: 'Rangka atap gudang',
        customerId: customer.id,
        contractValue: '50.000.000',
        taxMode: 'none',
        terms: [{ label: 'Pelunasan', percent: '100' }],
      }),
      { userId, name: 'Kasir' },
    ),
  )
  projectId = project.id
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenantA, tenantB]))
  await admin.delete(schema.user).where(inArray(schema.user.id, [userId, fieldUserId]))
  await app.$client.end()
  await admin.$client.end()
})

const transaction = (overrides: Record<string, unknown>) =>
  cashTransactionInput.parse({
    direction: 'out',
    accountId: pettyCash,
    date: '2026-11-03',
    amount: '100.000',
    description: 'Beli kawat las',
    categoryId: category['out:Material'],
    ...overrides,
  })

describe('reading a cash book sheet', () => {
  // Shaped like the old IJT "Laporan Keuangan" export.
  const sheet: Cell[][] = [
    ['LAPORAN KEUANGAN 2025', null, null, null, null],
    [null, null, null, null, null],
    ['Tanggal', 'Keterangan', 'Kredit', 'Debit', 'Saldo'],
    [null, 'Sisa Kas 2024', null, null, 102843496],
    [new Date(Date.UTC(2025, 0, 2)), 'Terima DP PT Sinar', 50000000, null, null],
    [null, 'Beli besi hollow 40x40', null, 'Rp 1.250.000', null],
    ['03/01/2025', 'Makan siang tukang', null, 85000, null],
    ['kemarin', 'Bensin', null, 20000, null],
    [null, null, null, null, null],
    [null, 'Total', 50000000, 1355000, null],
  ]

  it('finds the columns, treating kredit as money in like the old books', () => {
    expect(detectLayout(sheet)).toEqual({
      headerRow: 2,
      headers: ['Tanggal', 'Keterangan', 'Kredit', 'Debit', 'Saldo'],
      columns: { date: 0, balance: 4, description: 1, in: 2, out: 3 },
      ambiguous: true,
    })
    const plain = detectLayout([['Tgl', 'Uraian', 'Masuk', 'Keluar', 'Kategori']])
    expect(plain).toMatchObject({
      ambiguous: false,
      columns: { date: 0, description: 1, in: 2, out: 3, category: 4 },
    })
    expect(detectLayout([['Nama', 'Alamat']])).toBeNull()
  })

  it('reads rows, repeating the date above and keeping the opening balance aside', () => {
    const layout = detectLayout(sheet)
    if (!layout) throw new Error('no layout')
    const parsed = parseCashSheet(sheet, layout)
    expect(parsed.openingBalance).toEqual({
      line: 4,
      description: 'Sisa Kas 2024',
      amount: '102843496.00',
    })
    expect(parsed.rows).toEqual([
      expect.objectContaining({
        line: 5,
        date: '2025-01-02',
        direction: 'in',
        amount: '50000000.00',
      }),
      expect.objectContaining({
        line: 6,
        date: '2025-01-02',
        direction: 'out',
        amount: '1250000.00',
        description: 'Beli besi hollow 40x40',
      }),
      expect.objectContaining({
        line: 7,
        date: '2025-01-03',
        direction: 'out',
        amount: '85000.00',
      }),
    ])
    expect(parsed.skipped).toEqual([
      { line: 8, reason: 'Tanggal "kemarin" tidak terbaca' },
      { line: 10, reason: 'Baris total' },
    ])
    const swapped = parseCashSheet(sheet, layout, { swap: true })
    expect(swapped.rows.map((r) => r.direction)).toEqual(['out', 'in', 'in'])
  })

  it('understands the usual ways of writing dates and amounts', () => {
    expect(cellDate('5 Jan 2025')).toBe('2025-01-05')
    expect(cellDate('17 Agustus 2025')).toBe('2025-08-17')
    expect(cellDate('05-01-25')).toBe('2025-01-05')
    expect(cellDate('2025-01-05')).toBe('2025-01-05')
    expect(cellDate(45658)).toBe('2025-01-01')
    expect(cellDate('31/02/2025')).toBeNull()
    expect(cellAmount('Rp 1.250.000')).toBe('1250000.00')
    expect(cellAmount('(85.000)')).toBe('85000.00')
    expect(cellAmount(-2500.5)).toBe('2500.50')
    expect(cellAmount(0)).toBeNull()
    expect(cellAmount('')).toBeNull()
  })

  it('guesses a category from the description', () => {
    expect(guessCategoryName('Beli besi hollow 40x40', 'out')).toBe('Material')
    expect(guessCategoryName('Bayar gaji minggu ke-2', 'out')).toBe('Upah & gaji')
    expect(guessCategoryName('Pelunasan invoice 0012', 'in')).toBe('Pembayaran pelanggan')
    expect(guessCategoryName('Makan siang tukang las', 'out')).toBe('Konsumsi')
    expect(guessCategoryName('Upah tukang las', 'out')).toBe('Upah & gaji')
    expect(guessCategoryName('Lain hal', 'out')).toBeNull()
  })
})

describe('cash accounts and transactions', () => {
  it('starts a tenant with petty cash and default categories', async () => {
    const accounts = await asA((tx) => listCashAccounts(tx))
    expect(accounts).toEqual([
      expect.objectContaining({ name: 'Kas kecil', kind: 'cash', balance: '0.00' }),
    ])
    pettyCash = accounts[0]?.id ?? ''
    const categories = await asA((tx) => listCashCategories(tx))
    for (const c of categories) category[`${c.direction}:${c.name}`] = c.id
    expect(Object.keys(category)).toEqual(
      expect.arrayContaining(['in:Pembayaran pelanggan', 'out:Material', 'out:Lain-lain']),
    )
    bank = (
      await asA((tx) =>
        createCashAccount(
          tx,
          cashAccountInput.parse({
            name: 'BCA Operasional',
            kind: 'bank',
            bankName: 'BCA',
            accountNumber: '123 456 7890',
            openingBalance: '10.000.000',
          }),
        ),
      )
    ).id
    await expect(
      asA((tx) =>
        createCashAccount(tx, cashAccountInput.parse({ name: 'kas KECIL', kind: 'cash' })),
      ),
    ).rejects.toThrow('Akun "kas KECIL" sudah ada')
  })

  it('keeps a running balance per account across months', async () => {
    await asA(async (tx) => {
      await createCashTransaction(
        tx,
        transaction({
          direction: 'in',
          amount: '2.000.000',
          date: '2026-10-28',
          description: 'Isi kas kecil',
          categoryId: category['in:Setoran modal'],
        }),
        actor,
      )
      await createCashTransaction(tx, transaction({ date: '2026-11-03' }), actor)
      await createCashTransaction(
        tx,
        transaction({
          date: '2026-11-05',
          amount: '350.000',
          description: 'Bensin pickup',
          categoryId: category['out:Transport & BBM'],
        }),
        actor,
      )
    })
    const book = await asA((tx) =>
      listCashTransactions(tx, { account: pettyCash, month: '2026-11' }),
    )
    expect(book.period).toEqual({
      kind: 'month',
      key: '2026-11',
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(book.summary).toEqual({
      opening: '2000000.00',
      totalIn: '0.00',
      totalOut: '450000.00',
      closing: '1550000.00',
      previous: {
        key: '2026-10',
        from: '2026-10-01',
        to: '2026-10-31',
        totalIn: '2000000.00',
        totalOut: '0.00',
      },
    })
    expect(book.rows.map((r) => [r.description, r.balance])).toEqual([
      ['Bensin pickup', '1550000.00'],
      ['Beli kawat las', '1900000.00'],
    ])
    expect(book.rows[1]).toMatchObject({
      category: { name: 'Material' },
      account: { name: 'Kas kecil' },
      createdByName: 'Kasir',
    })
  })

  it('moves money between accounts without counting it as income or spending', async () => {
    await asA((tx) =>
      createCashTransfer(
        tx,
        cashTransferInput.parse({
          fromAccountId: bank,
          toAccountId: pettyCash,
          date: '2026-11-10',
          amount: '1.000.000',
        }),
        actor,
      ),
    )
    const all = await asA((tx) => listCashTransactions(tx, { month: '2026-11' }))
    expect(all.summary).toEqual({
      opening: '12000000.00',
      totalIn: '0.00',
      totalOut: '450000.00',
      closing: '11550000.00',
      // October in full, as November is over; the transfer counts in neither month.
      previous: {
        key: '2026-10',
        from: '2026-10-01',
        to: '2026-10-31',
        totalIn: '2000000.00',
        totalOut: '0.00',
      },
    })
    // A quarter and a year hold the same entries, set against the period before.
    const quarter = await asA((tx) => listCashTransactions(tx, { period: '2026-Q4' }))
    expect(quarter.period).toMatchObject({ kind: 'quarter', from: '2026-10-01', to: '2026-12-31' })
    expect(quarter.summary).toMatchObject({
      opening: '10000000.00',
      totalIn: '2000000.00',
      totalOut: '450000.00',
      previous: { key: '2026-Q3', totalIn: '0.00', totalOut: '0.00' },
    })
    const year = await asA((tx) => listCashTransactions(tx, { period: '2026', month: '2026-01' }))
    expect(year.period?.key).toBe('2026')
    expect(year.summary.previous?.key).toBe('2025')
    const transfer = all.rows.filter((r) => r.transferId)
    expect(transfer.map((r) => [r.account.name, r.direction, r.transferAccountName])).toEqual(
      expect.arrayContaining([
        ['BCA Operasional', 'out', 'Kas kecil'],
        ['Kas kecil', 'in', 'BCA Operasional'],
      ]),
    )
    expect(transfer[0]?.description).toBe('Transfer BCA Operasional ke Kas kecil')

    const accounts = await asA((tx) => listCashAccounts(tx))
    expect(accounts.map((a) => [a.name, a.balance])).toEqual([
      ['Kas kecil', '2550000.00'],
      ['BCA Operasional', '9000000.00'],
    ])

    // Deleting one half removes the whole transfer.
    const half = transfer[0]?.id ?? ''
    await expect(asA((tx) => updateCashTransaction(tx, half, transaction({})))).rejects.toThrow(
      'Transfer tidak bisa diubah',
    )
    await asA((tx) => deleteCashTransaction(tx, half))
    const after = await asA((tx) => listCashTransactions(tx, { month: '2026-11' }))
    expect(after.rows.filter((r) => r.transferId)).toEqual([])
  })

  it('allocates spending to a project by cost type', async () => {
    await asA(async (tx) => {
      await createCashTransaction(
        tx,
        transaction({
          description: 'Plat 6mm 4x8',
          amount: '4.200.000',
          projectId,
          costType: 'material',
        }),
        { userId: fieldUserId },
      )
      await createCashTransaction(
        tx,
        transaction({
          description: 'Upah las minggu 1',
          amount: '1.500.000',
          projectId,
          costType: 'labor',
          categoryId: category['out:Upah & gaji'],
        }),
        actor,
      )
    })
    expect(() => transaction({ projectId, costType: null, description: 'Tanpa jenis' })).toThrow(
      'Pilih jenis biaya',
    )

    const summary = await asA((tx) => projectCashSummary(tx, projectId))
    expect(summary).toEqual({
      costs: { material: '4200000.00', labor: '1500000.00', subcontract: '0.00', other: '0.00' },
      totalCost: '5700000.00',
      totalIn: '0.00',
      fromStock: '0.00',
      transactions: 2,
    })
    const forProject = await asA((tx) => listCashTransactions(tx, { project: projectId }))
    expect(forProject.period).toBeNull()
    expect(forProject.summary.opening).toBeNull()
    expect(forProject.rows.map((r) => r.project?.name)).toEqual([
      'Rangka atap gudang',
      'Rangka atap gudang',
    ])

    // Field staff see only what they recorded, without balances.
    const mine = await asA((tx) =>
      listCashTransactions(tx, { month: '2026-11' }, { createdBy: fieldUserId }),
    )
    expect(mine.rows.map((r) => r.description)).toEqual(['Plat 6mm 4x8'])
    expect(mine.rows[0]?.balance).toBeNull()
    expect(mine.summary.opening).toBeNull()
  })

  it('lets field staff change only their own fresh project costs', () => {
    const now = new Date('2026-11-03T10:00:00Z')
    const own = {
      createdBy: fieldUserId,
      createdAt: new Date('2026-11-03T08:00:00Z'),
      projectId,
      direction: 'out' as const,
      source: 'manual' as const,
    }
    expect(isOwnRecentProjectCost(own, fieldUserId, now)).toBe(true)
    expect(isOwnRecentProjectCost(own, userId, now)).toBe(false)
    expect(isOwnRecentProjectCost({ ...own, projectId: null }, fieldUserId, now)).toBe(false)
    expect(isOwnRecentProjectCost(own, fieldUserId, new Date('2026-11-04T09:00:00Z'))).toBe(false)
  })

  it('refuses mismatched categories and archived accounts', async () => {
    await expect(
      asA((tx) =>
        createCashTransaction(
          tx,
          transaction({ direction: 'in', categoryId: category['out:Material'] }),
          actor,
        ),
      ),
    ).rejects.toThrow('Kategori "Material" untuk uang keluar')
    await asA((tx) =>
      updateCashAccount(
        tx,
        bank,
        cashAccountInput.parse({ name: 'BCA Operasional', kind: 'bank', archived: true }),
      ),
    )
    const error = await asA((tx) =>
      createCashTransaction(tx, transaction({ accountId: bank }), actor),
    ).catch((e) => e)
    expect(error).toBeInstanceOf(DomainError)
    expect(error.message).toBe('Akun "BCA Operasional" sudah diarsipkan')
    await expect(
      asA((tx) => deleteCashCategory(tx, category['out:Material'] ?? '')),
    ).rejects.toThrow('Kategori ini sudah dipakai')
  })

  it('imports a sheet as one batch, guessing categories, and undoes it', async () => {
    const result = await asA((tx) =>
      importCashTransactions(
        tx,
        cashImportInput.parse({
          accountId: pettyCash,
          fileName: 'Laporan Keuangan 2025.xlsx',
          openingBalance: '102843496',
          rows: [
            { date: '2025-01-02', direction: 'in', amount: '50000000', description: 'Terima DP' },
            {
              date: '2025-01-02',
              direction: 'out',
              amount: '1250000',
              description: 'Beli besi hollow',
            },
            {
              date: '2025-01-03',
              direction: 'out',
              amount: '85000',
              description: 'Entah apa',
              category: 'konsumsi',
            },
            { date: '2025-01-04', direction: 'out', amount: '10000', description: 'Misteri' },
          ],
        }),
        actor,
      ),
    )
    expect(result.rowCount).toBe(4)
    const book = await asA((tx) =>
      listCashTransactions(tx, { account: pettyCash, month: '2025-01' }),
    )
    expect(book.summary.opening).toBe('102843496.00')
    expect(book.rows.map((r) => [r.description, r.category?.name])).toEqual([
      ['Misteri', 'Lain-lain'],
      ['Entah apa', 'Konsumsi'],
      ['Beli besi hollow', 'Material'],
      ['Terima DP', 'Pembayaran pelanggan'],
    ])
    expect(await asA((tx) => listCashImports(tx))).toEqual([
      expect.objectContaining({ fileName: 'Laporan Keuangan 2025.xlsx', rowCount: 4 }),
    ])

    await asA((tx) => undoCashImport(tx, result.id))
    const undone = await asA((tx) =>
      listCashTransactions(tx, { account: pettyCash, month: '2025-01' }),
    )
    expect(undone.rows).toEqual([])
  })

  it('keeps tenants apart', async () => {
    const other = await asB((tx) => listCashTransactions(tx, { month: '2026-11' }))
    expect(other.rows).toEqual([])
    const accounts = await asB((tx) => listCashAccounts(tx))
    expect(accounts.map((a) => a.name)).toEqual(['Kas kecil'])
    await expect(
      asB((tx) => deleteCashTransaction(tx, (accounts[0]?.id as string) ?? '')),
    ).rejects.toThrow('Transaksi tidak ditemukan')
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
