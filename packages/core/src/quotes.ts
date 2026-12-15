import { randomBytes } from 'node:crypto'
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, desc, eq, max, ne, notInArray, sql } from 'drizzle-orm'
import { recordAudit, transactionActor } from './audit'
import { DomainError } from './errors'
import { linkLeadToQuote, winLeadsForQuote } from './leads'
import { calculateTotals, lineAmount } from './money'
import { addDays, quoteNumber, todayIn } from './numbering'
import type { QuoteAction, QuoteData } from './schemas'
import { allocateNumber, getTenantSettings } from './settings'

const { customers, invoices, projects, quoteItems, quoteLinks, quotes } = schema

type QuoteStatus = (typeof quotes.$inferSelect)['status']

/** The person acting in the app, recorded on accept/reject. */
export type Actor = { userId: string; name: string }

/** Allowed status changes. Anything else is refused. */
const transitions: Record<QuoteAction, { from: QuoteStatus[]; to: QuoteStatus }> = {
  send: { from: ['draft'], to: 'sent' },
  accept: { from: ['sent'], to: 'accepted' },
  reject: { from: ['sent'], to: 'rejected' },
  cancel: { from: ['draft', 'sent'], to: 'cancelled' },
}

const statusLabel: Record<QuoteStatus, string> = {
  draft: 'draft',
  sent: 'terkirim',
  accepted: 'disetujui',
  rejected: 'ditolak',
  cancelled: 'dibatalkan',
  superseded: 'sudah direvisi',
}

const actionLabel: Record<QuoteAction, string> = {
  send: 'dikirim',
  accept: 'disetujui',
  reject: 'ditolak',
  cancel: 'dibatalkan',
}

/** A sent or rejected quote can be revised; the revision starts as a draft. */
const revisable: QuoteStatus[] = ['sent', 'rejected']

export async function listQuotes(tx: Tx, filter: { status?: QuoteStatus } = {}) {
  const rows = await tx
    .select({
      id: quotes.id,
      baseNumber: quotes.baseNumber,
      revision: quotes.revision,
      status: quotes.status,
      subject: quotes.subject,
      customerName: sql<string>`${quotes.customerSnapshot}->>'name'`,
      issueDate: quotes.issueDate,
      validUntil: quotes.validUntil,
      total: quotes.total,
      projectId: projects.id,
      // Billed directly (not through a project): such a quote can't become a project.
      invoiceId: sql<string | null>`(
        select ${invoices.id} from ${invoices}
        where ${invoices.quoteId} = ${quotes.id} and ${invoices.status} <> 'cancelled'
        limit 1
      )`,
    })
    .from(quotes)
    .leftJoin(projects, eq(projects.quoteId, quotes.id))
    .where(filter.status ? eq(quotes.status, filter.status) : ne(quotes.status, 'superseded'))
    .orderBy(desc(quotes.issueDate), desc(quotes.createdAt))
  return rows.map(({ baseNumber, revision, ...row }) => ({
    ...row,
    revision,
    number: quoteNumber(baseNumber, revision),
  }))
}

export async function getQuote(tx: Tx, id: string) {
  const [quote] = await tx.select().from(quotes).where(eq(quotes.id, id))
  if (!quote) throw new DomainError('not_found', 'Penawaran tidak ditemukan')

  // Sequential on purpose: one transaction is one connection, which runs one query at a time.
  const items = await tx
    .select()
    .from(quoteItems)
    .where(eq(quoteItems.quoteId, id))
    .orderBy(quoteItems.position)
  const revisions = await tx
    .select({
      id: quotes.id,
      revision: quotes.revision,
      status: quotes.status,
      validUntil: quotes.validUntil,
      createdAt: quotes.createdAt,
    })
    .from(quotes)
    .where(eq(quotes.baseNumber, quote.baseNumber))
    .orderBy(desc(quotes.revision))
  const [link] = await tx
    .select({
      token: quoteLinks.token,
      viewCount: quoteLinks.viewCount,
      lastViewedAt: quoteLinks.lastViewedAt,
      lastEmailedAt: quoteLinks.lastEmailedAt,
      lastEmailedTo: quoteLinks.lastEmailedTo,
    })
    .from(quoteLinks)
    .where(eq(quoteLinks.baseNumber, quote.baseNumber))
  const [project] = await tx
    .select({ id: projects.id, number: projects.number, status: projects.status })
    .from(projects)
    .where(eq(projects.quoteId, id))
  const [invoice] = await tx
    .select({ id: invoices.id, number: invoices.number })
    .from(invoices)
    .where(and(eq(invoices.quoteId, id), ne(invoices.status, 'cancelled')))

  return {
    ...quote,
    number: quoteNumber(quote.baseNumber, quote.revision),
    link: link ?? null,
    project: project ?? null,
    invoice: invoice ?? null,
    items,
    revisions: revisions.map((r) => ({ ...r, number: quoteNumber(quote.baseNumber, r.revision) })),
  }
}

export async function createQuote(
  tx: Tx,
  data: QuoteData,
  { userId, leadId, actorName }: { userId: string; leadId?: string | null; actorName?: string },
) {
  const settings = await getTenantSettings(tx)
  const customerSnapshot = await loadCustomerSnapshot(tx, data.customerId)
  const baseNumber = await allocateQuoteNumber(tx, settings, data.issueDate)

  const { items, ...fields } = data
  const totals = calculateTotals(items, { mode: data.taxMode, rate: settings.taxRate })
  const [quote] = await tx
    .insert(quotes)
    .values({
      ...fields,
      ...totalsColumns(totals),
      baseNumber,
      customerSnapshot,
      taxRate: settings.taxRate,
      createdBy: userId,
    })
    .returning({ id: quotes.id })
  if (!quote) throw new Error('createQuote: insert returned no row')

  await insertItems(tx, quote.id, items)
  if (leadId) {
    await linkLeadToQuote(
      tx,
      leadId,
      { baseNumber, customerId: data.customerId },
      { userId, name: actorName ?? '' },
    )
  }
  return getQuote(tx, quote.id)
}

/** Replaces a draft's fields and items. Sent quotes are immutable; revise them instead. */
export async function updateQuote(tx: Tx, id: string, data: QuoteData) {
  const quote = await lockQuote(tx, id)
  if (quote.status !== 'draft') {
    throw new DomainError(
      'invalid_state',
      'Hanya draft yang bisa diubah. Buat revisi untuk mengubah.',
    )
  }
  // Every revision shares one customer link, so a revision can't go to another customer.
  if (data.customerId !== quote.customerId && quote.revision > 0) {
    throw new DomainError(
      'invalid_input',
      'Customer revisi penawaran tidak bisa diganti. Buat penawaran baru untuk customer lain.',
    )
  }

  const customerSnapshot = await loadCustomerSnapshot(tx, data.customerId)
  const { items, ...fields } = data
  const totals = calculateTotals(items, { mode: data.taxMode, rate: quote.taxRate })
  await tx
    .update(quotes)
    .set({ ...fields, ...totalsColumns(totals), customerSnapshot })
    .where(eq(quotes.id, id))
  await tx.delete(quoteItems).where(eq(quoteItems.quoteId, id))
  await insertItems(tx, id, items)
  return getQuote(tx, id)
}

export async function transitionQuote(tx: Tx, id: string, action: QuoteAction, actor: Actor) {
  const quote = await lockQuote(tx, id)
  const rule = transitions[action]
  if (!rule.from.includes(quote.status)) {
    throw new DomainError(
      'invalid_state',
      `Penawaran ${statusLabel[quote.status]} tidak bisa ${actionLabel[action]}`,
    )
  }

  const now = new Date()
  const decided = action === 'accept' || action === 'reject'
  await tx
    .update(quotes)
    .set({
      status: rule.to,
      ...(action === 'send' ? { sentAt: now } : {}),
      ...(decided
        ? {
            decidedAt: now,
            decisionSource: 'staff' as const,
            decidedByName: actor.name,
            decisionNote: null,
          }
        : {}),
    })
    .where(eq(quotes.id, id))
  if (action === 'accept') {
    await winLeadsForQuote(tx, quote.baseNumber, { userId: actor.userId, name: actor.name })
  }
  // Sending makes the customer link available right away.
  if (action === 'send') await ensureQuoteLink(tx, quote.baseNumber, actor.userId)
  return getQuote(tx, id)
}

/**
 * New revision with the same base number: a draft copy dated today. The old one
 * becomes `superseded` and stays in the history.
 */
export async function reviseQuote(tx: Tx, id: string, { userId }: { userId: string }) {
  const quote = await lockQuote(tx, id)
  if (!revisable.includes(quote.status)) {
    throw new DomainError(
      'invalid_state',
      'Hanya penawaran terkirim atau ditolak yang bisa direvisi',
    )
  }

  const settings = await getTenantSettings(tx)
  const [latest] = await tx
    .select({ revision: max(quotes.revision) })
    .from(quotes)
    .where(eq(quotes.baseNumber, quote.baseNumber))
  const issueDate = todayIn()

  const {
    id: _id,
    tenantId: _tenantId,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    sentAt: _sentAt,
    decidedAt: _decidedAt,
    decisionSource: _decisionSource,
    decidedByName: _decidedByName,
    decisionNote: _decisionNote,
    customerViewedAt: _customerViewedAt,
    ...copy
  } = quote
  const [revision] = await tx
    .insert(quotes)
    .values({
      ...copy,
      revision: (latest?.revision ?? quote.revision) + 1,
      status: 'draft',
      issueDate,
      validUntil: addDays(issueDate, settings.quoteValidityDays),
      createdBy: userId,
    })
    .returning({ id: quotes.id })
  if (!revision) throw new Error('reviseQuote: insert returned no row')

  const items = await tx.select().from(quoteItems).where(eq(quoteItems.quoteId, id))
  if (items.length > 0) {
    await tx.insert(quoteItems).values(
      items.map(({ id: _itemId, tenantId: _t, quoteId: _q, ...item }) => ({
        ...item,
        quoteId: revision.id,
      })),
    )
  }
  await tx.update(quotes).set({ status: 'superseded' }).where(eq(quotes.id, id))
  return getQuote(tx, revision.id)
}

/** 32 url-safe characters, 192 random bits: the secret part of a public link. */
const newLinkToken = () => randomBytes(24).toString('base64url')

/** The public link for a quote's base number, created on first use. */
async function ensureQuoteLink(tx: Tx, baseNumber: string, userId: string) {
  await tx
    .insert(quoteLinks)
    .values({ token: newLinkToken(), baseNumber, createdBy: userId })
    .onConflictDoNothing()
}

/**
 * Creates the customer link of a sent quote, or replaces its token with `reset`
 * so the old link stops working. Every revision shares one link.
 */
export async function createQuoteLink(
  tx: Tx,
  id: string,
  { userId, reset }: { userId: string; reset: boolean },
) {
  const quote = await lockQuote(tx, id)
  if (quote.status === 'draft') {
    throw new DomainError('invalid_state', 'Kirim penawaran dulu sebelum membagikan link')
  }
  if (reset) await tx.delete(quoteLinks).where(eq(quoteLinks.baseNumber, quote.baseNumber))
  await ensureQuoteLink(tx, quote.baseNumber, userId)
  return getQuote(tx, id)
}

const emailable: QuoteStatus[] = ['sent', 'accepted', 'rejected']

/** The quote about to be emailed: sent at least once, so its customer link exists. */
export async function quoteForEmail(tx: Tx, id: string) {
  const quote = await getQuote(tx, id)
  if (!emailable.includes(quote.status)) {
    throw new DomainError(
      'invalid_state',
      quote.status === 'draft'
        ? 'Kirim penawaran dulu sebelum mengirim email'
        : `Penawaran ${statusLabel[quote.status]} tidak bisa dikirim lagi`,
    )
  }
  if (!quote.link) throw new DomainError('invalid_state', 'Buat link pelanggan dulu')
  return { ...quote, link: quote.link }
}

/** Remembers an email that went out: on the link for the page, in the audit log for the record. */
export async function recordQuoteEmail(
  tx: Tx,
  id: string,
  sent: { to: string[]; cc: string[]; subject: string; attachPdf: boolean },
) {
  const quote = await getQuote(tx, id)
  await tx
    .update(quoteLinks)
    .set({ lastEmailedAt: new Date(), lastEmailedTo: sent.to.join(', ') })
    .where(eq(quoteLinks.baseNumber, quote.baseNumber))
  await recordAudit(tx, {
    actor: await transactionActor(tx),
    action: 'insert',
    entity: 'quote_emails',
    entityId: id,
    label: quote.number,
    changes: {
      to: sent.to.join(', '),
      cc: sent.cc.length ? sent.cc.join(', ') : null,
      subject: sent.subject,
      pdf: sent.attachPdf,
    },
  })
  return getQuote(tx, id)
}

/** Next free quote number for the document date. */
function allocateQuoteNumber(
  tx: Tx,
  settings: Awaited<ReturnType<typeof getTenantSettings>>,
  date: string,
) {
  return allocateNumber(tx, {
    docType: 'quote',
    format: settings.quoteNumberFormat,
    reset: settings.quoteNumberReset,
    code: settings.documentCode,
    date,
    label: 'penawaran',
    isTaken: async (baseNumber) => {
      const [taken] = await tx
        .select({ id: quotes.id })
        .from(quotes)
        .where(eq(quotes.baseNumber, baseNumber))
        .limit(1)
      return Boolean(taken)
    },
  })
}

/** Defaults for a new quote form. */
/** `%`, `_` and `\` match themselves in a LIKE pattern. */
const likeWord = (word: string) => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

/**
 * Lines of earlier quotes whose description, details or customer contain every
 * word of `search`, newest first: the prices the business used before.
 * Cancelled quotes and revised-away versions are left out.
 */
export async function quoteItemHistory(tx: Tx, search: string, limit = 20) {
  const words = search.trim().split(/\s+/).filter(Boolean).slice(0, 6)
  const text = sql`${quoteItems.description} || ' ' || coalesce(${quoteItems.details}, '') || ' ' || coalesce(${quotes.customerSnapshot}->>'name', '')`
  const rows = await tx
    .select({
      quoteId: quotes.id,
      baseNumber: quotes.baseNumber,
      revision: quotes.revision,
      status: quotes.status,
      issueDate: quotes.issueDate,
      customerName: sql<string>`${quotes.customerSnapshot}->>'name'`,
      description: quoteItems.description,
      details: quoteItems.details,
      qty: quoteItems.qty,
      unit: quoteItems.unit,
      unitPrice: quoteItems.unitPrice,
      discount: quoteItems.discount,
    })
    .from(quoteItems)
    .innerJoin(quotes, eq(quotes.id, quoteItems.quoteId))
    .where(
      and(
        notInArray(quotes.status, ['cancelled', 'superseded']),
        ...words.map((w) => sql`${text} ilike ${likeWord(w)}`),
      ),
    )
    .orderBy(desc(quotes.issueDate), desc(quotes.createdAt), quoteItems.position)
    .limit(limit)
  return rows.map(({ baseNumber, revision, ...row }) => ({
    ...row,
    quoteNumber: quoteNumber(baseNumber, revision),
  }))
}

export async function quoteDefaults(tx: Tx) {
  const settings = await getTenantSettings(tx)
  const issueDate = todayIn()
  return {
    issueDate,
    validUntil: addDays(issueDate, settings.quoteValidityDays),
    terms: settings.quoteTerms,
    taxMode: settings.taxMode,
    taxRate: settings.taxRate,
    /** For the sample quote of a new tenant. */
    mainJobKind: settings.mainJobKind,
  }
}

async function lockQuote(tx: Tx, id: string) {
  const [quote] = await tx.select().from(quotes).where(eq(quotes.id, id)).for('update')
  if (!quote) throw new DomainError('not_found', 'Penawaran tidak ditemukan')
  return quote
}

export async function loadCustomerSnapshot(tx: Tx, customerId: string) {
  const [customer] = await tx
    .select({
      name: customers.name,
      phone: customers.phone,
      email: customers.email,
      address: customers.address,
      npwp: customers.npwp,
      pkp: customers.pkp,
    })
    .from(customers)
    .where(eq(customers.id, customerId))
  if (!customer) throw new DomainError('invalid_input', 'Customer tidak ditemukan')
  return customer
}

async function insertItems(tx: Tx, quoteId: string, items: QuoteData['items']) {
  await tx.insert(quoteItems).values(
    items.map((item, index) => ({
      ...item,
      quoteId,
      position: index + 1,
      amount: lineAmount(item),
    })),
  )
}

function totalsColumns(totals: ReturnType<typeof calculateTotals>) {
  return {
    subtotal: totals.subtotal,
    discount: totals.discount,
    taxBase: totals.taxBase,
    tax: totals.tax,
    total: totals.total,
  }
}
