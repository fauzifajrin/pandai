import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { assertCanActivateProject, isActiveProjectStatus } from './billing'
import { DomainError } from './errors'
import { latestProgress } from './field-updates'
import { assertFileKind, fileSummary } from './files'
import { calculateTotals, splitByPercent, type TaxMode } from './money'
import { quoteNumber, todayIn } from './numbering'
import type { Actor } from './quotes'
import type { ProjectData, ProjectStatus, ProjectStatusChange, ProjectView } from './schemas'
import { allocateNumber, getTenantSettings } from './settings'

const { customers, invoices, projectActivities, projectTerms, projects, quotes } = schema

export const projectStatusLabel: Record<ProjectStatus, string> = {
  preparation: 'Persiapan',
  fabrication: 'Fabrikasi',
  delivery: 'Kirim/Pasang',
  completed: 'Selesai',
  retention: 'Retensi',
  closed: 'Tutup',
  cancelled: 'Dibatalkan',
}

const viewStatuses: Record<ProjectView, ProjectStatus[] | null> = {
  active: ['preparation', 'fabrication', 'delivery'],
  done: ['completed', 'retention'],
  closed: ['closed', 'cancelled'],
  all: null,
}

/** `showValue: false` leaves out the contract value, for roles that may not see money. */
export async function listProjects(
  tx: Tx,
  { view }: { view: ProjectView },
  { showValue = true }: { showValue?: boolean } = {},
) {
  const statuses = viewStatuses[view]
  const rows = await tx
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      status: projects.status,
      customerName: customers.name,
      location: projects.location,
      startDate: projects.startDate,
      targetDate: projects.targetDate,
      total: projects.total,
    })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(statuses ? inArray(projects.status, statuses) : undefined)
    .orderBy(
      // Running work: nearest deadline first. Elsewhere: newest first.
      ...(view === 'active' ? [sql`${projects.targetDate} asc nulls last`] : []),
      desc(projects.createdAt),
    )
  const progress = await latestProgress(
    tx,
    rows.map((r) => r.id),
  )
  return rows.map((r) => ({
    ...r,
    total: showValue ? r.total : null,
    percent: progress.get(r.id)?.percent ?? null,
  }))
}

export async function getProject(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      project: projects,
      customer: {
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        email: customers.email,
        address: customers.address,
      },
    })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(eq(projects.id, id))
  if (!row) throw new DomainError('not_found', 'Proyek tidak ditemukan')
  const { project, customer } = row
  const poFile = await fileSummary(tx, project.poFileId)

  const terms = await tx
    .select({
      id: projectTerms.id,
      label: projectTerms.label,
      percent: projectTerms.percent,
      note: projectTerms.note,
      requiresBast: projectTerms.requiresBast,
    })
    .from(projectTerms)
    .where(eq(projectTerms.projectId, id))
    .orderBy(asc(projectTerms.position))
  const amounts = splitByPercent(
    project.total,
    terms.map((t) => t.percent),
  )

  const activities = await tx
    .select({
      id: projectActivities.id,
      kind: projectActivities.kind,
      fromStatus: projectActivities.fromStatus,
      toStatus: projectActivities.toStatus,
      note: projectActivities.note,
      actorName: projectActivities.actorName,
      createdAt: projectActivities.createdAt,
    })
    .from(projectActivities)
    .where(eq(projectActivities.projectId, id))
    .orderBy(desc(projectActivities.createdAt))

  const [quote] = project.quoteId
    ? await tx
        .select({
          id: quotes.id,
          baseNumber: quotes.baseNumber,
          revision: quotes.revision,
          status: quotes.status,
          subject: quotes.subject,
          issueDate: quotes.issueDate,
          validUntil: quotes.validUntil,
          subtotal: quotes.subtotal,
          total: quotes.total,
        })
        .from(quotes)
        .where(eq(quotes.id, project.quoteId))
    : []

  return {
    ...project,
    customer,
    poFile,
    quote: quote
      ? {
          id: quote.id,
          number: quoteNumber(quote.baseNumber, quote.revision),
          status: quote.status,
          subject: quote.subject,
          issueDate: quote.issueDate,
          validUntil: quote.validUntil,
          subtotal: quote.subtotal,
          total: quote.total,
        }
      : null,
    terms: terms.map((t, i) => ({ ...t, amount: amounts[i] ?? '0.00' })),
    activities,
    valueHidden: false as const,
  }
}

export type ProjectDetail = Awaited<ReturnType<typeof getProject>>

/** A project without its money (contract value, tax, termin amounts, the quote), for field staff. */
export function hideProjectValue(detail: ProjectDetail) {
  const {
    contractValue: _value,
    taxBase: _taxBase,
    tax: _tax,
    total: _total,
    quote: _quote,
    terms,
    ...rest
  } = detail
  return {
    ...rest,
    // A PO shows prices too.
    poFile: null,
    terms: terms.map(({ amount: _amount, ...t }) => t),
    valueHidden: true as const,
  }
}

/** Defaults for the new project form, prefilled from an accepted quote when one is given. */
export async function projectDefaults(tx: Tx, { quoteId }: { quoteId?: string } = {}) {
  const settings = await getTenantSettings(tx)
  const base = {
    startDate: todayIn(),
    taxMode: settings.taxMode,
    taxRate: settings.taxRate,
    quote: null,
  }
  if (!quoteId) return base

  const quote = await convertibleQuote(tx, quoteId)
  return {
    ...base,
    taxMode: quote.taxMode,
    taxRate: quote.taxRate,
    quote: {
      id: quote.id,
      number: quoteNumber(quote.baseNumber, quote.revision),
      subject: quote.subject,
      customerId: quote.customerId,
      customerName: quote.customerSnapshot.name,
      paymentTerms: quote.paymentTerms,
      subtotal: quote.subtotal,
      total: quote.total,
    },
  }
}

/**
 * New project, from an accepted quote (FR-QUO-6) or from a customer PO alone.
 * A quote fixes the customer and the PPN rate it was priced with.
 */
export async function createProject(tx: Tx, data: ProjectData, actor: Actor) {
  await assertCanActivateProject(tx)
  const settings = await getTenantSettings(tx)
  const quote = data.quoteId ? await convertibleQuote(tx, data.quoteId, { lock: true }) : null
  const customerId = quote?.customerId ?? data.customerId
  if (!quote) await assertCustomer(tx, customerId)
  await assertFileKind(tx, data.poFileId, 'po')
  const taxRate = quote?.taxRate ?? settings.taxRate

  const number = await allocateNumber(tx, {
    docType: 'project',
    format: settings.projectNumberFormat,
    reset: settings.projectNumberReset,
    code: settings.documentCode,
    date: todayIn(),
    label: 'proyek',
    isTaken: async (candidate) => {
      const [taken] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.number, candidate))
        .limit(1)
      return Boolean(taken)
    },
  })

  const { terms, quoteId: _quoteId, ...fields } = data
  const [project] = await tx
    .insert(projects)
    .values({
      ...fields,
      ...contractColumns(data.contractValue, data.taxMode, taxRate),
      number,
      customerId,
      quoteId: quote?.id ?? null,
      taxRate,
      createdBy: actor.userId,
    })
    .returning({ id: projects.id })
  if (!project) throw new Error('createProject: insert returned no row')

  await insertTerms(tx, project.id, terms)
  await tx.insert(projectActivities).values({
    projectId: project.id,
    kind: 'created',
    toStatus: 'preparation',
    note: quote ? `Dari penawaran ${quoteNumber(quote.baseNumber, quote.revision)}` : null,
    userId: actor.userId,
    actorName: actor.name,
    createdAt: new Date(),
  })
  return getProject(tx, project.id)
}

/** Replaces a project's details and payment schedule. The status changes separately. */
export async function updateProject(tx: Tx, id: string, data: ProjectData) {
  const project = await lockProject(tx, id)
  if (project.quoteId && data.customerId !== project.customerId) {
    throw new DomainError('invalid_input', 'Pelanggan proyek dari penawaran tidak bisa diganti')
  }
  await assertCustomer(tx, data.customerId)
  await assertFileKind(tx, data.poFileId, 'po')

  const { terms, quoteId: _quoteId, ...fields } = data
  await tx
    .update(projects)
    .set({ ...fields, ...contractColumns(data.contractValue, data.taxMode, project.taxRate) })
    .where(eq(projects.id, id))
  await syncTerms(tx, id, terms)
  return getProject(tx, id)
}

/**
 * Moves a project to another stage. Any stage can be chosen, including going
 * back or reopening, and each change is kept in the timeline.
 */
export async function setProjectStatus(
  tx: Tx,
  id: string,
  change: ProjectStatusChange,
  actor: Actor,
  { canCancel = true }: { canCancel?: boolean } = {},
) {
  const project = await lockProject(tx, id)
  if (!canCancel && (change.status === 'cancelled' || project.status === 'cancelled')) {
    throw new DomainError('forbidden', 'Membatalkan atau membuka lagi proyek hanya oleh admin')
  }
  if (project.status === change.status) {
    throw new DomainError(
      'invalid_state',
      `Proyek sudah di tahap ${projectStatusLabel[change.status]}`,
    )
  }
  if (isActiveProjectStatus(change.status) && !isActiveProjectStatus(project.status)) {
    await assertCanActivateProject(tx)
  }
  const now = new Date()
  await tx
    .update(projects)
    .set({ status: change.status, statusChangedAt: now })
    .where(eq(projects.id, id))
  await tx.insert(projectActivities).values({
    projectId: id,
    kind: 'status',
    fromStatus: project.status,
    toStatus: change.status,
    note: change.note ?? null,
    userId: actor.userId,
    actorName: actor.name,
    createdAt: now,
  })
  return getProject(tx, id)
}

/** An accepted quote that has no project yet and wasn't billed directly. */
async function convertibleQuote(tx: Tx, quoteId: string, { lock = false } = {}) {
  const query = tx.select().from(quotes).where(eq(quotes.id, quoteId))
  const [quote] = lock ? await query.for('update') : await query
  if (!quote) throw new DomainError('not_found', 'Penawaran tidak ditemukan')
  if (quote.status !== 'accepted') {
    throw new DomainError(
      'invalid_state',
      'Hanya penawaran yang sudah disetujui yang bisa dijadikan proyek',
    )
  }
  const [existing] = await tx
    .select({ number: projects.number })
    .from(projects)
    .where(eq(projects.quoteId, quoteId))
  if (existing) {
    throw new DomainError('invalid_state', `Penawaran ini sudah jadi proyek ${existing.number}`)
  }
  // Billed directly from the quote: a project would bill the same work again on its termin.
  const [invoiced] = await tx
    .select({ number: invoices.number })
    .from(invoices)
    .where(and(eq(invoices.quoteId, quoteId), ne(invoices.status, 'cancelled')))
    .limit(1)
  if (invoiced) {
    throw new DomainError(
      'invalid_state',
      `Penawaran ini sudah ditagih langsung di invoice ${invoiced.number}. Batalkan invoice itu dulu kalau mau dijadikan proyek.`,
    )
  }
  return quote
}

async function lockProject(tx: Tx, id: string) {
  const [project] = await tx.select().from(projects).where(eq(projects.id, id)).for('update')
  if (!project) throw new DomainError('not_found', 'Proyek tidak ditemukan')
  return project
}

async function assertCustomer(tx: Tx, customerId: string) {
  const [customer] = await tx
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId))
  if (!customer) throw new DomainError('invalid_input', 'Pelanggan tidak ditemukan')
}

async function insertTerms(tx: Tx, projectId: string, terms: ProjectData['terms']) {
  if (terms.length === 0) return
  await tx
    .insert(projectTerms)
    .values(
      terms.map(({ id: _id, ...term }, index) => ({ ...term, projectId, position: index + 1 })),
    )
}

/**
 * Saves the payment schedule, keeping the ids of termin that stay so their
 * invoices remain linked. A termin with a live invoice can't be removed.
 */
async function syncTerms(tx: Tx, projectId: string, terms: ProjectData['terms']) {
  const existing = await tx
    .select({ id: projectTerms.id, label: projectTerms.label })
    .from(projectTerms)
    .where(eq(projectTerms.projectId, projectId))
  const kept = new Set(terms.flatMap((t) => (t.id ? [t.id] : [])))
  const removed = existing.filter((t) => !kept.has(t.id))

  if (removed.length > 0) {
    const removedIds = removed.map((t) => t.id)
    const [billed] = await tx
      .select({ termId: invoices.termId, number: invoices.number })
      .from(invoices)
      .where(and(inArray(invoices.termId, removedIds), ne(invoices.status, 'cancelled')))
      .limit(1)
    if (billed) {
      const label = removed.find((t) => t.id === billed.termId)?.label ?? ''
      throw new DomainError(
        'invalid_state',
        `Termin "${label}" sudah ditagih di invoice ${billed.number}, jadi tidak bisa dihapus`,
      )
    }
    // Cancelled invoices keep their history without the termin.
    await tx.update(invoices).set({ termId: null }).where(inArray(invoices.termId, removedIds))
    await tx.delete(projectTerms).where(inArray(projectTerms.id, removedIds))
  }

  const existingIds = new Set(existing.map((t) => t.id))
  for (const [index, { id, ...term }] of terms.entries()) {
    const position = index + 1
    if (id && existingIds.has(id)) {
      await tx
        .update(projectTerms)
        .set({ ...term, position })
        .where(eq(projectTerms.id, id))
    } else {
      await tx.insert(projectTerms).values({ ...term, projectId, position })
    }
  }
}

/** Contract value before PPN, with the PPN worked out the same way as on a quote. */
function contractColumns(value: string, mode: TaxMode, rate: string) {
  const totals = calculateTotals([{ qty: 1, unitPrice: value }], { mode, rate })
  return {
    contractValue: totals.subtotal,
    taxBase: totals.taxBase,
    tax: totals.tax,
    total: totals.total,
  }
}
