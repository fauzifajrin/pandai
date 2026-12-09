// What a customer sees and does through a quote's public link, without an account.
import type { Db, Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { getFile } from './files'
import { winLeadsForQuote } from './leads'
import { notify } from './notifications'
import { quoteNumber, todayIn } from './numbering'
import type { QuoteDecision } from './schemas'
import { getTenantSettings } from './settings'

const { organization, quoteItems, quoteLinks, quotes } = schema

const currentTenant = sql`current_setting('app.tenant_id', true)`

/**
 * The tenant and base number behind a link token, or null. Runs before any
 * tenant is known, through a SQL function that reads only the matching row.
 */
export async function resolveQuoteLink(db: Db, token: string) {
  const { rows } = await db.execute<{ tenant_id: string; base_number: string }>(
    sql`select tenant_id, base_number from resolve_quote_link(${token})`,
  )
  const row = rows[0]
  return row ? { tenantId: row.tenant_id, baseNumber: row.base_number } : null
}

/** Letterhead details printed on the public page. Bank and tax ids stay internal. */
async function publicCompany(tx: Tx) {
  const s = await getTenantSettings(tx)
  const [org] = await tx
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, currentTenant))
  return {
    name: org?.name ?? '',
    tagline: s.companyTagline,
    address: s.companyAddress,
    email: s.companyEmail,
    website: s.companyWebsite,
    contact: s.companyContact,
    signerName: s.signerName,
    signerTitle: s.signerTitle,
    /** Changes when the logo is replaced, so the logo URL can be cached for good. */
    logoVersion: s.logoFileId,
  }
}

/** The tenant's logo file for the public page, or null. */
export async function publicLogo(tx: Tx) {
  const s = await getTenantSettings(tx)
  return s.logoFileId ? getFile(tx, s.logoFileId) : null
}

/** The newest revision of a base number. A draft means a revision is being prepared. */
async function latestRevision(tx: Tx, baseNumber: string, { lock = false } = {}) {
  const query = tx
    .select()
    .from(quotes)
    .where(eq(quotes.baseNumber, baseNumber))
    .orderBy(desc(quotes.revision))
    .limit(1)
  const [quote] = await (lock ? query.for('update') : query)
  return quote
}

/**
 * The quote behind a link, as the customer may see it: no internal notes, no
 * ids. `recordView` counts the visit and notifies the team on the first view of
 * a sent revision; it is off when a member of the tenant opens the link.
 */
export async function getPublicQuote(
  tx: Tx,
  baseNumber: string,
  { recordView }: { recordView: boolean },
) {
  const company = await publicCompany(tx)
  const quote = await latestRevision(tx, baseNumber)
  if (!quote || quote.status === 'draft' || quote.status === 'superseded') {
    return { state: 'unavailable' as const, company }
  }
  const number = quoteNumber(quote.baseNumber, quote.revision)

  if (recordView) {
    const now = new Date()
    await tx
      .update(quoteLinks)
      .set({ viewCount: sql`${quoteLinks.viewCount} + 1`, lastViewedAt: now })
      .where(eq(quoteLinks.baseNumber, baseNumber))
    // Only one concurrent first view wins the update, so the team is notified once.
    const [first] = await tx
      .update(quotes)
      .set({ customerViewedAt: now })
      .where(and(eq(quotes.id, quote.id), isNull(quotes.customerViewedAt)))
      .returning({ id: quotes.id })
    if (first && quote.status === 'sent') {
      await notify(tx, {
        kind: 'quote_viewed',
        title: 'Penawaran dibuka pelanggan',
        body: `${quote.customerSnapshot.name} · ${number}`,
        quoteId: quote.id,
      })
    }
  }

  const items = await tx
    .select({
      position: quoteItems.position,
      description: quoteItems.description,
      details: quoteItems.details,
      qty: quoteItems.qty,
      unit: quoteItems.unit,
      unitPrice: quoteItems.unitPrice,
      discount: quoteItems.discount,
      amount: quoteItems.amount,
    })
    .from(quoteItems)
    .where(eq(quoteItems.quoteId, quote.id))
    .orderBy(quoteItems.position)

  return {
    state: 'ready' as const,
    company,
    quote: {
      number,
      revision: quote.revision,
      status: quote.status,
      expired: quote.status === 'sent' && quote.validUntil < todayIn(),
      subject: quote.subject,
      attention: quote.attention,
      customer: { name: quote.customerSnapshot.name, address: quote.customerSnapshot.address },
      issueDate: quote.issueDate,
      validUntil: quote.validUntil,
      paymentTerms: quote.paymentTerms,
      terms: quote.terms,
      taxMode: quote.taxMode,
      taxRate: quote.taxRate,
      subtotal: quote.subtotal,
      discount: quote.discount,
      taxBase: quote.taxBase,
      tax: quote.tax,
      total: quote.total,
      decidedAt: quote.decidedAt,
      decidedByName: quote.decisionSource === 'customer' ? quote.decidedByName : null,
      items,
    },
  }
}

const closedMessage = {
  accepted: 'Penawaran ini sudah disetujui',
  rejected: 'Penawaran ini sudah ditolak',
  cancelled: 'Penawaran ini sudah dibatalkan',
} as const

/** The customer accepts or rejects the newest sent revision. The team is notified. */
export async function decideQuote(tx: Tx, baseNumber: string, input: QuoteDecision) {
  const quote = await latestRevision(tx, baseNumber, { lock: true })
  if (!quote || quote.status === 'draft' || quote.status === 'superseded') {
    throw new DomainError(
      'invalid_state',
      'Penawaran sedang diperbarui. Tunggu versi terbaru dari kami.',
    )
  }
  if (quote.revision !== input.revision) {
    throw new DomainError(
      'invalid_state',
      'Penawaran ini sudah diperbarui. Muat ulang halaman untuk melihat versi terbaru.',
    )
  }
  if (quote.status !== 'sent') throw new DomainError('invalid_state', closedMessage[quote.status])
  if (quote.validUntil < todayIn()) {
    throw new DomainError(
      'invalid_state',
      'Masa berlaku penawaran sudah lewat. Hubungi kami untuk penawaran baru.',
    )
  }

  const name = input.name.trim()
  const note = input.note?.trim() || null
  const accepted = input.decision === 'accept'
  await tx
    .update(quotes)
    .set({
      status: accepted ? 'accepted' : 'rejected',
      decidedAt: new Date(),
      decisionSource: 'customer',
      decidedByName: name,
      decisionNote: note,
    })
    .where(eq(quotes.id, quote.id))

  if (accepted) {
    await winLeadsForQuote(tx, quote.baseNumber, { userId: null, name: `${name} (pelanggan)` })
  }
  const number = quoteNumber(quote.baseNumber, quote.revision)
  await notify(tx, {
    kind: accepted ? 'quote_accepted' : 'quote_rejected',
    title: accepted ? 'Penawaran disetujui pelanggan' : 'Penawaran ditolak pelanggan',
    body: `${quote.customerSnapshot.name} · ${number} · oleh ${name}${note ? `: “${note}”` : ''}`,
    quoteId: quote.id,
  })
  return getPublicQuote(tx, baseNumber, { recordView: false })
}
