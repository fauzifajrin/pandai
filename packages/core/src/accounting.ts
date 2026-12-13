// Journal export for accounting software (PRD: "cukup ekspor ke software
// akuntansi", no double-entry books in the app). Sales are booked when the
// invoice is issued (receivable, revenue, PPN keluaran, retention held back);
// customer payments settle the receivable with any PPh the customer withheld;
// everything else in the cash book is booked when the money moved, against the
// account of its category.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm'
import {
  defaultCashAccountCodes,
  defaultCategoryCode,
  isCatchAllCategory,
  type JournalEntry,
  type JournalLine,
  type JournalSource,
  type LedgerKey,
  ledgerAccounts,
  ledgerKeys,
} from './ledger'
import type { LedgerSetupData } from './schemas'
import { getTenantSettings } from './settings'

const {
  cashAccounts,
  cashCategories,
  cashTransactions,
  invoicePayments,
  invoices,
  projects,
  tenantSettings,
  vendors,
} = schema

const D = Decimal.clone({ precision: 40 })
const money = (v: Decimal.Value) => new D(v).toFixed(2)

// ── Account codes ──

export async function getLedgerSetup(tx: Tx) {
  const settings = await getTenantSettings(tx)
  const accounts = await tx
    .select({
      id: cashAccounts.id,
      name: cashAccounts.name,
      kind: cashAccounts.kind,
      archived: cashAccounts.archived,
      code: cashAccounts.accountCode,
      openingBalance: cashAccounts.openingBalance,
    })
    .from(cashAccounts)
    .orderBy(asc(cashAccounts.archived), asc(cashAccounts.position), asc(cashAccounts.name))
  const accountDefaults = defaultCashAccountCodes(accounts)
  const categories = await tx
    .select({
      id: cashCategories.id,
      name: cashCategories.name,
      direction: cashCategories.direction,
      archived: cashCategories.archived,
      code: cashCategories.accountCode,
    })
    .from(cashCategories)
    .orderBy(
      asc(cashCategories.direction),
      asc(cashCategories.archived),
      asc(cashCategories.position),
      asc(cashCategories.name),
    )
  const stored = settings.ledgerCodes
  return {
    fixed: ledgerKeys.map((key) => ({
      key,
      name: ledgerAccounts[key].name,
      hint: ledgerAccounts[key].hint,
      code: stored[key] ?? null,
      defaultCode: ledgerAccounts[key].code,
    })),
    cashAccounts: accounts.map((a) => ({
      ...a,
      defaultCode: accountDefaults.get(a.id) ?? '1-10001',
    })),
    categories: categories.map((c) => ({
      ...c,
      /** Null: the catch-all account for its direction. */
      defaultCode: defaultCategoryCode(c.direction, c.name),
    })),
  }
}

export type LedgerSetup = Awaited<ReturnType<typeof getLedgerSetup>>

export async function updateLedgerSetup(tx: Tx, data: LedgerSetupData) {
  const settings = await getTenantSettings(tx)
  const ledgerCodes = { ...settings.ledgerCodes }
  for (const key of ledgerKeys) {
    if (!(key in data.fixed)) continue
    const code = data.fixed[key]
    if (code) ledgerCodes[key] = code
    else delete ledgerCodes[key]
  }
  await tx.update(tenantSettings).set({ ledgerCodes })
  for (const a of data.cashAccounts) {
    await tx.update(cashAccounts).set({ accountCode: a.code }).where(eq(cashAccounts.id, a.id))
  }
  for (const c of data.categories) {
    await tx.update(cashCategories).set({ accountCode: c.code }).where(eq(cashCategories.id, c.id))
  }
}

/** The code and name each kind of line is booked to. */
function chart(setup: LedgerSetup) {
  const fixed = new Map(
    setup.fixed.map((f) => [f.key, { code: f.code ?? f.defaultCode, name: f.name }]),
  )
  const account = (key: LedgerKey) => fixed.get(key) ?? { ...ledgerAccounts[key] }
  const cash = new Map(
    setup.cashAccounts.map((a) => [a.id, { code: a.code ?? a.defaultCode, name: a.name }]),
  )
  const categories = new Map(setup.categories.map((c) => [c.id, c]))
  /** Categories booked to the catch-all account because nobody gave them a code. */
  const unmapped = new Set<string>()
  return {
    account,
    cash: (id: string) => cash.get(id) ?? { code: '1-10001', name: 'Kas' },
    category: (id: string | null, direction: 'in' | 'out') => {
      const c = id ? categories.get(id) : undefined
      const code = c?.code ?? c?.defaultCode
      if (c && code) return { code, name: c.name }
      if (c && !isCatchAllCategory(c.name)) unmapped.add(`${direction}:${c.name}`)
      return account(direction === 'out' ? 'otherExpense' : 'otherIncome')
    },
    unmapped,
  }
}

// ── The journal ──

const line = (
  to: { code: string; name: string },
  side: 'debit' | 'credit',
  amount: Decimal.Value,
): JournalLine => ({
  code: to.code,
  name: to.name,
  debit: side === 'debit' ? money(amount) : '0.00',
  credit: side === 'credit' ? money(amount) : '0.00',
})

const nonZero = (lines: JournalLine[]) =>
  lines.filter((l) => new D(l.debit).gt(0) || new D(l.credit).gt(0))

const compact = (date: string) => date.replaceAll('-', '')
const shortId = (id: string) => id.slice(0, 8).toUpperCase()

const sourceOrder: Record<JournalSource, number> = { invoice: 0, payment: 1, cash: 2, transfer: 3 }

/** Every journal entry dated from `from` to `to`, with per-account totals and the sheets beside it. */
export async function accountingJournal(tx: Tx, { from, to }: { from: string; to: string }) {
  const setup = await getLedgerSetup(tx)
  const book = chart(setup)
  const entries: JournalEntry[] = []
  const projectLabel = sql<
    string | null
  >`case when ${projects.id} is null then null else ${projects.number} || ' · ' || ${projects.name} end`

  // Invoices issued in the period.
  const sales = await tx
    .select({
      id: invoices.id,
      number: invoices.number,
      kind: invoices.kind,
      status: invoices.status,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      subject: invoices.subject,
      customer: sql<string>`${invoices.customerSnapshot}->>'name'`,
      npwp: sql<string | null>`nullif(${invoices.customerSnapshot}->>'npwp', '')`,
      project: projectLabel,
      taxMode: invoices.taxMode,
      subtotal: invoices.subtotal,
      discount: invoices.discount,
      taxBase: invoices.taxBase,
      tax: invoices.tax,
      total: invoices.total,
      retention: invoices.retention,
      amountDue: invoices.amountDue,
      paidAmount: invoices.paidAmount,
      taxInvoiceNumber: invoices.taxInvoiceNumber,
    })
    .from(invoices)
    .leftJoin(projects, eq(projects.id, invoices.projectId))
    .where(
      and(
        inArray(invoices.status, ['sent', 'partial', 'paid']),
        gte(invoices.issueDate, from),
        lte(invoices.issueDate, to),
      ),
    )
    .orderBy(asc(invoices.issueDate), asc(invoices.number))
  for (const inv of sales) {
    const beforeTax = new D(inv.total).minus(inv.tax)
    // A retention invoice bills what earlier termin invoices held back: their
    // revenue and PPN were booked then, so it only moves the receivable.
    const credit =
      inv.kind === 'retention' ? book.account('retentionReceivable') : book.account('revenue')
    entries.push({
      date: inv.issueDate,
      ref: inv.number,
      description: inv.subject,
      source: 'invoice',
      contact: inv.customer,
      project: inv.project,
      lines: nonZero([
        line(book.account('receivable'), 'debit', inv.amountDue),
        line(book.account('retentionReceivable'), 'debit', inv.retention),
        line(credit, 'credit', beforeTax),
        line(book.account('outputVat'), 'credit', inv.tax),
      ]),
    })
  }

  // Customer payments received in the period.
  const receipts = await tx
    .select({
      id: invoicePayments.id,
      receiptNumber: invoicePayments.receiptNumber,
      date: invoicePayments.date,
      amount: invoicePayments.amount,
      withholdingKind: invoicePayments.withholdingKind,
      withholdingAmount: invoicePayments.withholdingAmount,
      accountId: invoicePayments.accountId,
      accountName: cashAccounts.name,
      invoiceNumber: invoices.number,
      customer: sql<string>`${invoices.customerSnapshot}->>'name'`,
      project: projectLabel,
    })
    .from(invoicePayments)
    .innerJoin(invoices, eq(invoices.id, invoicePayments.invoiceId))
    .innerJoin(cashAccounts, eq(cashAccounts.id, invoicePayments.accountId))
    .leftJoin(projects, eq(projects.id, invoices.projectId))
    .where(
      and(
        ne(invoices.status, 'cancelled'),
        gte(invoicePayments.date, from),
        lte(invoicePayments.date, to),
      ),
    )
    .orderBy(asc(invoicePayments.date), asc(invoicePayments.receiptNumber))
  for (const p of receipts) {
    const withheld = new D(p.withholdingAmount)
    entries.push({
      date: p.date,
      ref: p.receiptNumber,
      description: `Pembayaran ${p.invoiceNumber}`,
      source: 'payment',
      contact: p.customer,
      project: p.project,
      lines: nonZero([
        line(book.cash(p.accountId), 'debit', p.amount),
        line(book.account(p.withholdingKind === 'pph4_2' ? 'pph42' : 'pph23'), 'debit', withheld),
        line(book.account('receivable'), 'credit', new D(p.amount).plus(withheld)),
      ]),
    })
  }

  // The rest of the cash book: money in and out by category, and transfers.
  const cash = await tx
    .select({
      id: cashTransactions.id,
      date: cashTransactions.date,
      direction: cashTransactions.direction,
      amount: cashTransactions.amount,
      description: cashTransactions.description,
      accountId: cashTransactions.accountId,
      categoryId: cashTransactions.categoryId,
      transferId: cashTransactions.transferId,
      vendor: vendors.name,
      project: projectLabel,
    })
    .from(cashTransactions)
    .leftJoin(vendors, eq(vendors.id, cashTransactions.vendorId))
    .leftJoin(projects, eq(projects.id, cashTransactions.projectId))
    .where(
      and(
        ne(cashTransactions.source, 'invoice_payment'),
        gte(cashTransactions.date, from),
        lte(cashTransactions.date, to),
      ),
    )
    .orderBy(asc(cashTransactions.date), asc(cashTransactions.createdAt))
  const transfers = new Map<string, typeof cash>()
  for (const t of cash) {
    if (t.transferId) {
      transfers.set(t.transferId, [...(transfers.get(t.transferId) ?? []), t])
      continue
    }
    const cashSide = book.cash(t.accountId)
    const other = book.category(t.categoryId, t.direction)
    entries.push({
      date: t.date,
      ref: `KAS-${compact(t.date)}-${shortId(t.id)}`,
      description: t.description,
      source: 'cash',
      contact: t.vendor,
      project: t.project,
      lines:
        t.direction === 'out'
          ? [line(other, 'debit', t.amount), line(cashSide, 'credit', t.amount)]
          : [line(cashSide, 'debit', t.amount), line(other, 'credit', t.amount)],
    })
  }
  for (const [transferId, legs] of transfers) {
    const out = legs.find((l) => l.direction === 'out')
    const into = legs.find((l) => l.direction === 'in')
    const first = out ?? into
    if (!first) continue
    entries.push({
      date: first.date,
      ref: `TRF-${compact(first.date)}-${shortId(transferId)}`,
      description: first.description,
      source: 'transfer',
      contact: null,
      project: null,
      lines: [
        ...(into ? [line(book.cash(into.accountId), 'debit', into.amount)] : []),
        ...(out ? [line(book.cash(out.accountId), 'credit', out.amount)] : []),
      ],
    })
  }

  // Stable sort: within a day and source the query order stands (invoice and receipt number,
  // cash in the order it was entered). A ref tie-break would shuffle cash by its random id.
  entries.sort(
    (a, b) => a.date.localeCompare(b.date) || sourceOrder[a.source] - sourceOrder[b.source],
  )

  const byAccount = new Map<
    string,
    { code: string; name: string; debit: Decimal; credit: Decimal }
  >()
  let debit = new D(0)
  let credit = new D(0)
  for (const l of entries.flatMap((e) => e.lines)) {
    const row = byAccount.get(l.code) ?? {
      code: l.code,
      name: l.name,
      debit: new D(0),
      credit: new D(0),
    }
    row.debit = row.debit.plus(l.debit)
    row.credit = row.credit.plus(l.credit)
    byAccount.set(l.code, row)
    debit = debit.plus(l.debit)
    credit = credit.plus(l.credit)
  }

  const warnings = [...book.unmapped].map((key) => {
    const [direction, name] = key.split(/:(.*)/s) as ['in' | 'out', string]
    const fallback = book.account(direction === 'out' ? 'otherExpense' : 'otherIncome')
    return `Kategori "${name}" belum punya kode akun, jadi masuk ke ${fallback.name} (${fallback.code}).`
  })

  return {
    from,
    to,
    entries,
    accounts: [...byAccount.values()]
      .sort((a, b) => a.code.localeCompare(b.code, 'id', { numeric: true }))
      .map((a) => ({ ...a, debit: money(a.debit), credit: money(a.credit) })),
    totals: { debit: money(debit), credit: money(credit) },
    sales: sales.map(({ id: _id, kind, ...s }) => ({
      ...s,
      /**
       * Harga jual: before PPN, after discount (the subtotal already is). A retention
       * invoice sells nothing new: its revenue was the termin invoice's.
       */
      sellingPrice: kind === 'retention' ? '0.00' : money(s.subtotal),
    })),
    receipts: receipts.map(({ id: _id, accountId: _a, ...r }) => r),
    openingBalances: setup.cashAccounts
      .filter((a) => new D(a.openingBalance).abs().gt(0))
      .map((a) => ({ code: a.code ?? a.defaultCode, name: a.name, amount: a.openingBalance })),
    warnings,
  }
}
