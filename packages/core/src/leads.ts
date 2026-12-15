// Leads: prospective jobs from WhatsApp, phone, referrals or the website,
// followed up until they become a quote (and then won or lost).
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import Decimal from 'decimal.js'
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { quoteNumber } from './numbering'
import type { LeadData, LeadNoteInput, LeadSource, LeadStage } from './schemas'

const { customers, files, leadFiles, leadNotes, leads, member, quotes, user } = schema

export type LeadActor = { userId: string | null; name: string }

/** Still being followed up; `won` and `lost` are closed. */
export const openLeadStages: LeadStage[] = ['new', 'contacted', 'survey', 'quoted']

const stageLabel: Record<LeadStage, string> = {
  new: 'Baru',
  contacted: 'Dihubungi',
  survey: 'Survey',
  quoted: 'Penawaran',
  won: 'Menang',
  lost: 'Kalah',
}

const leadColumns = {
  id: leads.id,
  name: leads.name,
  company: leads.company,
  phone: leads.phone,
  email: leads.email,
  location: leads.location,
  jobType: leads.jobType,
  quantity: leads.quantity,
  description: leads.description,
  estimatedValue: leads.estimatedValue,
  source: leads.source,
  stage: leads.stage,
  stageChangedAt: leads.stageChangedAt,
  lostReason: leads.lostReason,
  followUpOn: leads.followUpOn,
  assignedTo: leads.assignedTo,
  assigneeName: user.name,
  customerId: leads.customerId,
  quoteBaseNumber: leads.quoteBaseNumber,
  createdAt: leads.createdAt,
}

/** The latest revision of each quote base number, keyed by base number. */
async function latestQuotes(tx: Tx, baseNumbers: string[]) {
  if (baseNumbers.length === 0) return new Map<string, LeadQuote>()
  const rows = await tx
    .selectDistinctOn([quotes.baseNumber], {
      id: quotes.id,
      baseNumber: quotes.baseNumber,
      revision: quotes.revision,
      status: quotes.status,
      total: quotes.total,
    })
    .from(quotes)
    .where(inArray(quotes.baseNumber, baseNumbers))
    .orderBy(quotes.baseNumber, desc(quotes.revision))
  return new Map(
    rows.map((q) => [
      q.baseNumber,
      { id: q.id, number: quoteNumber(q.baseNumber, q.revision), status: q.status, total: q.total },
    ]),
  )
}
type LeadQuote = {
  id: string
  number: string
  status: (typeof quotes.$inferSelect)['status']
  total: string
}

/**
 * What the open leads are worth, whichever tab is shown: each lead's latest quote, or its
 * estimate before there is one. `open` is the open tab's rows, when already loaded.
 */
async function openPipelineValue(
  tx: Tx,
  open: { estimatedValue: string | null; quote: { total: string } | null }[] | null,
) {
  let rows = open
  if (!rows) {
    const leadRows = await tx
      .select({ estimatedValue: leads.estimatedValue, quoteBaseNumber: leads.quoteBaseNumber })
      .from(leads)
      .where(inArray(leads.stage, openLeadStages))
    const quoteMap = await latestQuotes(
      tx,
      leadRows.flatMap((r) => (r.quoteBaseNumber ? [r.quoteBaseNumber] : [])),
    )
    rows = leadRows.map((r) => ({
      estimatedValue: r.estimatedValue,
      quote: r.quoteBaseNumber ? (quoteMap.get(r.quoteBaseNumber) ?? null) : null,
    }))
  }
  return rows
    .reduce((sum, l) => sum.plus(l.quote?.total ?? l.estimatedValue ?? 0), new Decimal(0))
    .toFixed(2)
}

export async function listLeads(tx: Tx, { view }: { view: 'open' | 'closed' | 'all' }) {
  const where =
    view === 'open'
      ? inArray(leads.stage, openLeadStages)
      : view === 'closed'
        ? inArray(leads.stage, ['won', 'lost'])
        : undefined
  const rows = await tx
    .select(leadColumns)
    .from(leads)
    .leftJoin(user, eq(user.id, leads.assignedTo))
    .where(where)
    // Open leads: the follow-up due first, then the newest. Closed: last closed first.
    .orderBy(
      ...(view === 'open'
        ? [sql`${leads.followUpOn} asc nulls last`, desc(leads.createdAt)]
        : [desc(leads.stageChangedAt)]),
    )
  const quoteMap = await latestQuotes(
    tx,
    rows.flatMap((r) => (r.quoteBaseNumber ? [r.quoteBaseNumber] : [])),
  )
  const stageCounts = await tx
    .select({ stage: leads.stage, count: count() })
    .from(leads)
    .groupBy(leads.stage)
  const listed = rows.map((r) => ({
    ...r,
    quote: r.quoteBaseNumber ? (quoteMap.get(r.quoteBaseNumber) ?? null) : null,
  }))
  return {
    rows: listed,
    openValue: await openPipelineValue(tx, view === 'open' ? listed : null),
    counts: Object.fromEntries(stageCounts.map((s) => [s.stage, s.count])) as Partial<
      Record<LeadStage, number>
    >,
  }
}

export async function getLead(tx: Tx, id: string) {
  const [row] = await tx
    .select(leadColumns)
    .from(leads)
    .leftJoin(user, eq(user.id, leads.assignedTo))
    .where(eq(leads.id, id))
  if (!row) throw new DomainError('not_found', 'Lead tidak ditemukan')
  const [customer] = row.customerId
    ? await tx
        .select({ id: customers.id, name: customers.name })
        .from(customers)
        .where(eq(customers.id, row.customerId))
    : []
  const quote = row.quoteBaseNumber
    ? ((await latestQuotes(tx, [row.quoteBaseNumber])).get(row.quoteBaseNumber) ?? null)
    : null
  const notes = await tx
    .select({
      id: leadNotes.id,
      kind: leadNotes.kind,
      fromStage: leadNotes.fromStage,
      toStage: leadNotes.toStage,
      body: leadNotes.body,
      actorName: leadNotes.actorName,
      createdAt: leadNotes.createdAt,
    })
    .from(leadNotes)
    .where(eq(leadNotes.leadId, id))
    .orderBy(desc(leadNotes.createdAt), desc(leadNotes.id))
  const attachments = await tx
    .select({
      id: files.id,
      name: files.name,
      contentType: files.contentType,
      size: files.size,
      createdAt: files.createdAt,
    })
    .from(leadFiles)
    .innerJoin(files, eq(files.id, leadFiles.fileId))
    .where(eq(leadFiles.leadId, id))
    .orderBy(asc(leadFiles.createdAt))
  return { ...row, customer: customer ?? null, quote, notes, attachments }
}

/** Refuses an assignee who isn't a member of this tenant. */
async function assertAssignee(tx: Tx, tenantId: string, userId: string | null | undefined) {
  if (!userId) return
  const [m] = await tx
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, tenantId), eq(member.userId, userId)))
  if (!m) throw new DomainError('invalid_input', 'Penanggung jawab bukan anggota tim')
}

export async function createLead(
  tx: Tx,
  data: LeadData,
  { tenantId, actor }: { tenantId: string; actor: LeadActor },
) {
  await assertAssignee(tx, tenantId, data.assignedTo)
  const [row] = await tx
    .insert(leads)
    .values({ ...data, createdBy: actor.userId })
    .returning({ id: leads.id })
  if (!row) throw new Error('createLead: insert returned no row')
  await tx.insert(leadNotes).values({
    leadId: row.id,
    kind: 'created',
    toStage: 'new',
    body: null,
    userId: actor.userId,
    actorName: actor.name,
  })
  return getLead(tx, row.id)
}

export async function updateLead(
  tx: Tx,
  id: string,
  data: LeadData,
  { tenantId }: { tenantId: string },
) {
  await assertAssignee(tx, tenantId, data.assignedTo)
  const [row] = await tx.update(leads).set(data).where(eq(leads.id, id)).returning({ id: leads.id })
  if (!row) throw new DomainError('not_found', 'Lead tidak ditemukan')
  return getLead(tx, id)
}

async function lockLead(tx: Tx, id: string) {
  const [row] = await tx.select().from(leads).where(eq(leads.id, id)).for('update')
  if (!row) throw new DomainError('not_found', 'Lead tidak ditemukan')
  return row
}

async function moveStage(
  tx: Tx,
  lead: { id: string; stage: LeadStage },
  to: LeadStage,
  note: string | null,
  actor: LeadActor,
) {
  await tx
    .update(leads)
    .set({ stage: to, stageChangedAt: new Date(), lostReason: to === 'lost' ? note : null })
    .where(eq(leads.id, lead.id))
  await tx.insert(leadNotes).values({
    leadId: lead.id,
    kind: 'stage',
    fromStage: lead.stage,
    toStage: to,
    body: note,
    userId: actor.userId,
    actorName: actor.name,
  })
}

export async function setLeadStage(
  tx: Tx,
  id: string,
  input: { stage: LeadStage; note?: string | null },
  actor: LeadActor,
) {
  const lead = await lockLead(tx, id)
  if (lead.stage === input.stage) return getLead(tx, id)
  if (input.stage === 'quoted' && !lead.quoteBaseNumber) {
    throw new DomainError(
      'invalid_state',
      'Buat penawarannya dari lead ini, statusnya pindah ke Penawaran otomatis',
    )
  }
  if (input.stage === 'lost' && !input.note) {
    throw new DomainError('invalid_input', 'Tulis alasan kalah, supaya bisa dievaluasi')
  }
  await moveStage(tx, lead, input.stage, input.note ?? null, actor)
  return getLead(tx, id)
}

export async function addLeadNote(tx: Tx, id: string, input: LeadNoteInput, actor: LeadActor) {
  await lockLead(tx, id)
  const body = input.body.trim()
  await tx.insert(leadNotes).values({
    leadId: id,
    kind: 'note',
    body,
    userId: actor.userId,
    actorName: actor.name,
  })
  // Logging a contact also bumps the date; an explicit empty value clears it.
  if (input.followUpOn !== undefined) {
    await tx
      .update(leads)
      .set({ followUpOn: input.followUpOn || null })
      .where(eq(leads.id, id))
  }
  return getLead(tx, id)
}

/** Deletes a lead that never got a quote; one with a quote stays as history. */
export async function deleteLead(tx: Tx, id: string) {
  const lead = await lockLead(tx, id)
  if (lead.quoteBaseNumber) {
    throw new DomainError(
      'invalid_state',
      'Lead ini sudah punya penawaran. Tandai Kalah saja kalau tidak jadi.',
    )
  }
  await tx.delete(leads).where(eq(leads.id, id))
}

/**
 * Makes (or reuses) the customer a quote for this lead is addressed to. The
 * company name wins over the person, who becomes the contact.
 */
export async function leadCustomer(tx: Tx, id: string) {
  const lead = await lockLead(tx, id)
  if (lead.customerId) return getLead(tx, id)
  const [customer] = await tx
    .insert(customers)
    .values({
      name: lead.company ?? lead.name,
      contactName: lead.company ? lead.name : null,
      phone: lead.phone,
      email: lead.email,
      address: lead.location,
    })
    .returning({ id: customers.id })
  if (!customer) throw new Error('leadCustomer: insert returned no row')
  await tx.update(leads).set({ customerId: customer.id }).where(eq(leads.id, id))
  return getLead(tx, id)
}

/**
 * Links a new quote to the lead it was made for and moves the lead to
 * Penawaran. Called inside the transaction that creates the quote.
 */
export async function linkLeadToQuote(
  tx: Tx,
  id: string,
  quote: { baseNumber: string; customerId: string },
  actor: LeadActor,
) {
  const lead = await lockLead(tx, id)
  if (lead.quoteBaseNumber && lead.quoteBaseNumber !== quote.baseNumber) {
    // A cancelled quote doesn't hold the lead: a new quote takes its place.
    const linked = (await latestQuotes(tx, [lead.quoteBaseNumber])).get(lead.quoteBaseNumber)
    if (linked && linked.status !== 'cancelled') {
      throw new DomainError('invalid_state', 'Lead ini sudah punya penawaran lain')
    }
  }
  if (lead.stage === 'won' || lead.stage === 'lost') {
    throw new DomainError('invalid_state', 'Lead ini sudah ditutup')
  }
  await tx
    .update(leads)
    .set({ quoteBaseNumber: quote.baseNumber, customerId: lead.customerId ?? quote.customerId })
    .where(eq(leads.id, id))
  if (lead.stage !== 'quoted') {
    await moveStage(tx, lead, 'quoted', `Penawaran ${quote.baseNumber} dibuat`, actor)
  }
}

/** A quote made for a lead was accepted: the lead is won. */
export async function winLeadsForQuote(tx: Tx, baseNumber: string, actor: LeadActor) {
  const rows = await tx
    .select({ id: leads.id, stage: leads.stage })
    .from(leads)
    .where(and(eq(leads.quoteBaseNumber, baseNumber), inArray(leads.stage, openLeadStages)))
    .for('update')
  for (const lead of rows) {
    await moveStage(tx, lead, 'won', 'Penawaran disetujui', actor)
  }
}

export async function attachLeadFile(tx: Tx, id: string, fileId: string) {
  await lockLead(tx, id)
  const [file] = await tx.select({ kind: files.kind }).from(files).where(eq(files.id, fileId))
  if (file?.kind !== 'attachment') {
    throw new DomainError('invalid_input', 'File tidak ditemukan. Unggah ulang filenya.')
  }
  await tx.insert(leadFiles).values({ leadId: id, fileId }).onConflictDoNothing()
  return getLead(tx, id)
}

export async function detachLeadFile(tx: Tx, id: string, fileId: string) {
  await tx.delete(leadFiles).where(and(eq(leadFiles.leadId, id), eq(leadFiles.fileId, fileId)))
  return getLead(tx, id)
}

/** Open leads whose follow-up date is today or earlier; for the dashboard. */
export async function dueLeadFollowUps(tx: Tx, today: string) {
  return tx
    .select({
      id: leads.id,
      name: leads.name,
      company: leads.company,
      jobType: leads.jobType,
      followUpOn: leads.followUpOn,
      stage: leads.stage,
    })
    .from(leads)
    .where(and(inArray(leads.stage, openLeadStages), sql`${leads.followUpOn} <= ${today}::date`))
    .orderBy(asc(leads.followUpOn))
    .limit(20)
}

export const leadStageLabel = stageLabel
export const leadSourceLabel: Record<LeadSource, string> = {
  whatsapp: 'WhatsApp',
  website: 'Website',
  phone: 'Telepon',
  referral: 'Referensi',
  walk_in: 'Datang langsung',
  other: 'Lainnya',
}
