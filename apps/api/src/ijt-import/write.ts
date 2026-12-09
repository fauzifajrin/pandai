// Writes an import plan into one tenant and checks the result adds up.
//
// Runs on the admin connection with every row's tenant_id set explicitly, not
// through withTenant: the audit trigger only logs changes made inside a tenant
// transaction, so the hundreds of migrated rows don't flood the tenant's
// activity log. One summary entry records the import instead. Everything is
// one transaction: if any total doesn't match, nothing is kept.
import { randomUUID } from 'node:crypto'
import { defaultCashCategories } from '@fabrikasi/core/cashbook'
import { formatRupiah } from '@fabrikasi/core/money'
import { defaultDocumentCode } from '@fabrikasi/core/numbering'
import type { Db, Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, eq, ne, or, sql } from 'drizzle-orm'
import { adjustmentCategory, ImportError, type ImportPlan, type SettingsPatch } from './plan'

const {
  auditLog,
  cashAccounts,
  cashCategories,
  cashImports,
  cashTransactions,
  customers,
  documentCounters,
  files,
  invoiceItems,
  invoicePayments,
  invoices,
  organization,
  quoteItems,
  quotes,
  tenantSettings,
  vendors,
} = schema

export interface StoredFile {
  id: string
  kind: 'logo' | 'signature'
  name: string
  contentType: string
  size: number
  storageKey: string
}

export interface Check {
  label: string
  expected: string
  actual: string
  ok: boolean
}

export interface ImportResult {
  tenant: { id: string; name: string; slug: string | null }
  committed: boolean
  checks: Check[]
  /** Settings fields filled from the old app (blank ones only). */
  settingsFilled: (keyof SettingsPatch)[]
  filesAttached: StoredFile['kind'][]
}

class DryRun extends Error {
  constructor(readonly result: ImportResult) {
    super('dry run')
  }
}

const customerPaymentCategory = defaultCashCategories.in[0]?.name ?? 'Pembayaran pelanggan'

function chunks<T>(rows: T[], size = 500) {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

export async function findTenant(db: Db, idOrSlug: string) {
  const [org] = await db
    .select({ id: organization.id, name: organization.name, slug: organization.slug })
    .from(organization)
    .where(or(eq(organization.id, idOrSlug), eq(organization.slug, idOrSlug)))
  if (!org) throw new ImportError(`Tenant "${idOrSlug}" tidak ditemukan (pakai id atau slug)`)
  return org
}

/** The import only goes into a tenant with no business data yet. */
export async function assertFreshTenant(tx: Db | Tx, tenantId: string) {
  const count = async (
    table:
      | typeof customers
      | typeof vendors
      | typeof quotes
      | typeof invoices
      | typeof cashTransactions,
  ) =>
    (
      await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(table)
        .where(eq(table.tenantId, tenantId))
    )[0]?.n ?? 0
  const found = {
    customer: await count(customers),
    vendor: await count(vendors),
    penawaran: await count(quotes),
    invoice: await count(invoices),
    'transaksi kas': await count(cashTransactions),
  }
  const filled = Object.entries(found).filter(([, n]) => n > 0)
  if (filled.length > 0) {
    throw new ImportError(
      `Tenant ini sudah berisi data (${filled.map(([what, n]) => `${n} ${what}`).join(', ')}). Migrasi hanya ke tenant yang masih kosong.`,
    )
  }
}

async function settingsRow(tx: Tx, tenantId: string, tenantName: string) {
  const [existing] = await tx
    .select()
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId))
  if (existing) return existing
  const [created] = await tx
    .insert(tenantSettings)
    .values({ tenantId, documentCode: defaultDocumentCode(tenantName) })
    .returning()
  if (!created) throw new Error('settingsRow: insert returned no row')
  return created
}

async function writeSettings(
  tx: Tx,
  tenantId: string,
  tenantName: string,
  plan: ImportPlan,
  stored: StoredFile[],
) {
  const current = await settingsRow(tx, tenantId, tenantName)
  const filled = (Object.keys(plan.settings) as (keyof SettingsPatch)[]).filter(
    (key) => plan.settings[key] && !current[key],
  )
  const update: Partial<typeof tenantSettings.$inferInsert> = Object.fromEntries(
    filled.map((key) => [key, plan.settings[key]]),
  )

  // Keep the old app's numbering so new documents continue its sequences.
  for (const f of plan.numberFormats) {
    if (f.docType === 'quote')
      Object.assign(update, { quoteNumberFormat: f.format, quoteNumberReset: 'never' })
    if (f.docType === 'invoice')
      Object.assign(update, { invoiceNumberFormat: f.format, invoiceNumberReset: 'never' })
    if (f.docType === 'receipt')
      Object.assign(update, { receiptNumberFormat: f.format, receiptNumberReset: 'never' })
  }

  const attached: StoredFile['kind'][] = []
  for (const file of stored) {
    await tx.insert(files).values({ ...file, tenantId })
    const column = file.kind === 'logo' ? 'logoFileId' : 'signatureFileId'
    if (!current[column]) {
      update[column] = file.id
      attached.push(file.kind)
    }
  }

  if (Object.keys(update).length > 0) {
    await tx.update(tenantSettings).set(update).where(eq(tenantSettings.tenantId, tenantId))
  }

  for (const f of plan.numberFormats) {
    await tx
      .insert(documentCounters)
      .values({ tenantId, docType: f.docType, period: '', lastValue: f.lastValue })
      .onConflictDoUpdate({
        target: [documentCounters.tenantId, documentCounters.docType, documentCounters.period],
        set: { lastValue: sql`greatest(${documentCounters.lastValue}, ${f.lastValue})` },
      })
  }
  return { filled, attached }
}

/** Category ids by `direction:name`, making the defaults and any missing ones. */
async function categoryIds(
  tx: Tx,
  tenantId: string,
  needed: { direction: 'in' | 'out'; name: string }[],
) {
  const load = () =>
    tx
      .select({
        id: cashCategories.id,
        direction: cashCategories.direction,
        name: cashCategories.name,
        position: cashCategories.position,
      })
      .from(cashCategories)
      .where(eq(cashCategories.tenantId, tenantId))
  let rows = await load()
  if (rows.length === 0) {
    await tx.insert(cashCategories).values(
      (['in', 'out'] as const).flatMap((direction) =>
        defaultCashCategories[direction].map((c, position) => ({
          tenantId,
          direction,
          name: c.name,
          position,
        })),
      ),
    )
    rows = await load()
  }
  const key = (direction: string, name: string) => `${direction}:${name.toLowerCase()}`
  const ids = new Map(rows.map((r) => [key(r.direction, r.name), r.id]))
  for (const n of needed) {
    if (ids.has(key(n.direction, n.name))) continue
    const position =
      Math.max(-1, ...rows.filter((r) => r.direction === n.direction).map((r) => r.position)) + 1
    const [created] = await tx
      .insert(cashCategories)
      .values({ tenantId, direction: n.direction, name: n.name, position })
      .returning({
        id: cashCategories.id,
        direction: cashCategories.direction,
        name: cashCategories.name,
        position: cashCategories.position,
      })
    if (!created) throw new Error('categoryIds: insert returned no row')
    rows.push(created)
    ids.set(key(n.direction, n.name), created.id)
  }
  return (direction: string, name: string) => {
    const id = ids.get(key(direction, name))
    if (!id) throw new Error(`categoryIds: no category ${direction}:${name}`)
    return id
  }
}

async function freeAccountName(tx: Tx, tenantId: string, name: string) {
  const taken = new Set(
    (
      await tx
        .select({ name: cashAccounts.name })
        .from(cashAccounts)
        .where(eq(cashAccounts.tenantId, tenantId))
    ).map((r) => r.name.toLowerCase()),
  )
  if (!taken.has(name.toLowerCase())) return name
  for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`
}

async function reconcile(tx: Tx, tenantId: string, plan: ImportPlan, cashAccountId: string) {
  const total = async (
    table: typeof quotes | typeof invoices | typeof invoicePayments,
    column: typeof quotes.total | typeof invoices.total | typeof invoicePayments.amount,
  ) => {
    const [row] = await tx
      .select({
        n: sql<number>`count(*)::int`,
        sum: sql<string>`coalesce(sum(${column}), 0)::numeric(15,2)::text`,
      })
      .from(table)
      .where(eq(table.tenantId, tenantId))
    return { n: row?.n ?? 0, sum: row?.sum ?? '0.00' }
  }
  const count = async (table: typeof customers | typeof vendors) =>
    (
      await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(table)
        .where(eq(table.tenantId, tenantId))
    )[0]?.n ?? 0

  const q = await total(quotes, quotes.total)
  const inv = await total(invoices, invoices.total)
  const pay = await total(invoicePayments, invoicePayments.amount)
  const [paid] = await tx
    .select({ sum: sql<string>`coalesce(sum(${invoices.paidAmount}), 0)::numeric(15,2)::text` })
    .from(invoices)
    .where(eq(invoices.tenantId, tenantId))
  const [cash] = await tx
    .select({
      balance: sql<string>`(${cashAccounts.openingBalance} + coalesce(sum(case when ${cashTransactions.direction} = 'in'
        then ${cashTransactions.amount} else -${cashTransactions.amount} end), 0))::numeric(15,2)::text`,
    })
    .from(cashAccounts)
    .leftJoin(cashTransactions, eq(cashTransactions.accountId, cashAccounts.id))
    .where(and(eq(cashAccounts.tenantId, tenantId), eq(cashAccounts.id, cashAccountId)))
    .groupBy(cashAccounts.id)
  const [entries] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(cashTransactions)
    .innerJoin(cashCategories, eq(cashCategories.id, cashTransactions.categoryId))
    .where(
      and(
        eq(cashTransactions.tenantId, tenantId),
        eq(cashTransactions.accountId, cashAccountId),
        ne(cashCategories.name, adjustmentCategory),
      ),
    )

  const e = plan.expected
  const rp = (v: string) => formatRupiah(v)
  const checks: Check[] = [
    { label: 'Customer', expected: String(e.customers), actual: String(await count(customers)) },
    { label: 'Vendor', expected: String(e.vendors), actual: String(await count(vendors)) },
    { label: 'Penawaran', expected: String(e.quotes), actual: String(q.n) },
    { label: 'Total penawaran', expected: rp(e.quoteTotal), actual: rp(q.sum) },
    { label: 'Invoice', expected: String(e.invoices), actual: String(inv.n) },
    { label: 'Total invoice', expected: rp(e.invoiceTotal), actual: rp(inv.sum) },
    { label: 'Pembayaran', expected: String(e.payments), actual: String(pay.n) },
    { label: 'Total pembayaran', expected: rp(e.paymentTotal), actual: rp(pay.sum) },
    { label: 'Terbayar di invoice', expected: rp(e.paymentTotal), actual: rp(paid?.sum ?? '0') },
    {
      label: 'Transaksi buku kas',
      expected: String(e.cashEntries),
      actual: String(entries?.n ?? 0),
    },
    {
      label: 'Saldo akhir buku kas',
      expected: rp(e.cashClosing),
      actual: rp(cash?.balance ?? '0'),
    },
  ].map((c) => ({ ...c, ok: c.expected === c.actual }))
  return checks
}

export async function writeIjtImport(
  db: Db,
  tenantId: string,
  plan: ImportPlan,
  { commit = false, stored = [] as StoredFile[] } = {},
): Promise<ImportResult> {
  const [tenant] = await db
    .select({ id: organization.id, name: organization.name, slug: organization.slug })
    .from(organization)
    .where(eq(organization.id, tenantId))
  if (!tenant) throw new ImportError(`Tenant ${tenantId} tidak ditemukan`)

  try {
    return await db.transaction(async (tx) => {
      // Two imports racing into the same tenant would both pass the check below.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ijt-import:${tenantId}`}))`)
      await assertFreshTenant(tx, tenantId)
      const settings = await writeSettings(tx, tenantId, tenant.name, plan, stored)

      // Customers and vendors
      const customerIds = new Map(plan.customers.map((c) => [c.key, randomUUID()]))
      for (const rows of chunks(plan.customers)) {
        await tx.insert(customers).values(
          rows.map(({ key, createdAt, ...c }) => ({
            ...c,
            id: customerIds.get(key),
            tenantId,
            createdAt,
            updatedAt: createdAt,
          })),
        )
      }
      for (const rows of chunks(plan.vendors)) {
        await tx
          .insert(vendors)
          .values(rows.map((v) => ({ ...v, tenantId, updatedAt: v.createdAt })))
      }
      const customerId = (key: string) => {
        const id = customerIds.get(key)
        if (!id) throw new Error(`writeIjtImport: no customer ${key}`)
        return id
      }

      // Quotes
      const quoteIds = new Map(plan.quotes.map((q) => [q.key, randomUUID()]))
      for (const rows of chunks(plan.quotes)) {
        await tx.insert(quotes).values(
          rows.map(({ key, customerKey, snapshot, lines: _, ...q }) => ({
            ...q,
            id: quoteIds.get(key),
            tenantId,
            revision: 0,
            customerId: customerId(customerKey),
            customerSnapshot: snapshot,
            decisionSource: q.decidedAt ? ('staff' as const) : null,
          })),
        )
      }
      const quoteLines = plan.quotes.flatMap((q) =>
        q.lines.map((line, i) => ({
          ...line,
          tenantId,
          quoteId: quoteIds.get(q.key) ?? '',
          position: i + 1,
        })),
      )
      for (const rows of chunks(quoteLines)) await tx.insert(quoteItems).values(rows)

      // Invoices
      const invoiceIds = new Map(plan.invoices.map((i) => [i.key, randomUUID()]))
      for (const rows of chunks(plan.invoices)) {
        await tx.insert(invoices).values(
          rows.map(({ key, customerKey, quoteKey, snapshot, lines: _, ...inv }) => ({
            ...inv,
            id: invoiceIds.get(key),
            tenantId,
            kind: 'regular' as const,
            customerId: customerId(customerKey),
            customerSnapshot: snapshot,
            quoteId: quoteKey ? quoteIds.get(quoteKey) : null,
          })),
        )
      }
      const invoiceLines = plan.invoices.flatMap((inv) =>
        inv.lines.map((line, i) => ({
          ...line,
          tenantId,
          invoiceId: invoiceIds.get(inv.key) ?? '',
          position: i + 1,
        })),
      )
      for (const rows of chunks(invoiceLines)) await tx.insert(invoiceItems).values(rows)

      // Cash book
      const category = await categoryIds(tx, tenantId, [
        ...plan.cash.entries.map((e) => ({ direction: e.direction, name: e.category })),
        ...(plan.payments.length > 0
          ? [{ direction: 'in' as const, name: customerPaymentCategory }]
          : []),
      ])
      const accountCount =
        (
          await tx
            .select({ n: sql<number>`count(*)::int` })
            .from(cashAccounts)
            .where(eq(cashAccounts.tenantId, tenantId))
        )[0]?.n ?? 0
      const [account] = await tx
        .insert(cashAccounts)
        .values({
          tenantId,
          name: await freeAccountName(tx, tenantId, plan.cash.accountName),
          kind: 'cash',
          openingBalance: plan.cash.openingBalance,
          position: accountCount,
        })
        .returning({ id: cashAccounts.id })
      if (!account) throw new Error('writeIjtImport: account insert returned no row')

      if (plan.cash.entries.length > 0) {
        const [batch] = await tx
          .insert(cashImports)
          .values({
            tenantId,
            accountId: account.id,
            fileName: 'Buku kas aplikasi IJT (migrasi)',
            rowCount: plan.cash.entries.length,
          })
          .returning({ id: cashImports.id })
        for (const rows of chunks(plan.cash.entries)) {
          await tx.insert(cashTransactions).values(
            rows.map((e) => ({
              tenantId,
              accountId: account.id,
              date: e.date,
              direction: e.direction,
              amount: e.amount,
              description: e.description,
              categoryId: category(e.direction, e.category),
              source: 'import' as const,
              importId: batch?.id,
              createdAt: e.createdAt,
              updatedAt: e.createdAt,
            })),
          )
        }
      }

      // Invoice payments, each with its money-in row in the archived account
      if (plan.payments.length > 0) {
        const [archive] = await tx
          .insert(cashAccounts)
          .values({
            tenantId,
            name: await freeAccountName(tx, tenantId, plan.paymentAccountName),
            kind: 'bank',
            archived: true,
            position: accountCount + 1,
          })
          .returning({ id: cashAccounts.id })
        if (!archive) throw new Error('writeIjtImport: archive account insert returned no row')
        for (const p of plan.payments) {
          const [cashRow] = await tx
            .insert(cashTransactions)
            .values({
              tenantId,
              accountId: archive.id,
              date: p.date,
              direction: 'in',
              amount: p.amount,
              description: `Pembayaran ${p.invoiceNumber} · ${p.customerName}`,
              categoryId: category('in', customerPaymentCategory),
              source: 'invoice_payment',
              createdAt: p.createdAt,
              updatedAt: p.createdAt,
            })
            .returning({ id: cashTransactions.id })
          if (!cashRow) throw new Error('writeIjtImport: payment cash insert returned no row')
          await tx.insert(invoicePayments).values({
            tenantId,
            invoiceId: invoiceIds.get(p.invoiceKey) ?? '',
            receiptNumber: p.receiptNumber,
            date: p.date,
            amount: p.amount,
            accountId: archive.id,
            cashTransactionId: cashRow.id,
            reference: p.reference,
            notes: p.notes,
            createdAt: p.createdAt,
          })
        }
      }

      // One activity-log entry for the whole import
      await tx.insert(auditLog).values({
        tenantId,
        action: 'insert',
        entity: 'data_import',
        label: 'dari aplikasi IJT',
        changes: {
          customers: plan.customers.length,
          vendors: plan.vendors.length,
          quotes: plan.quotes.length,
          invoices: plan.invoices.length,
          payments: plan.payments.length,
          cash_transactions: plan.cash.entries.length,
        },
      })

      const checks = await reconcile(tx, tenantId, plan, account.id)
      const failed = checks.filter((c) => !c.ok)
      if (failed.length > 0) {
        throw new ImportError(
          `Rekonsiliasi gagal, tidak ada yang disimpan:\n${failed.map((c) => `  ${c.label}: seharusnya ${c.expected}, hasil ${c.actual}`).join('\n')}`,
        )
      }
      const result: ImportResult = {
        tenant,
        committed: commit,
        checks,
        settingsFilled: settings.filled,
        filesAttached: settings.attached,
      }
      if (!commit) throw new DryRun(result)
      return result
    })
  } catch (error) {
    if (error instanceof DryRun) return error.result
    throw error
  }
}
