// The tenant's subscription: state, usage against the plan's limits, choosing
// a plan, paying an invoice, and the data export a lapsed tenant keeps.
import { type Db, schema, type Tx } from '@fabrikasi/db'
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  getTableName,
  gt,
  inArray,
  is,
  max,
  sql,
  sum,
} from 'drizzle-orm'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { DomainError } from './errors'
import { addDays, todayIn } from './numbering'
import {
  type AddonKey,
  type BillingCycle,
  checkoutTerms,
  featurePlans,
  GRACE_DAYS,
  normalizeAddons,
  type PlanFeature,
  type PlanKey,
  periodEnd,
  planFeatureLabel,
  plans,
  subscriptionState,
  TRIAL_DAYS,
} from './plans'
import { formatBytes } from './uploads'

const {
  subscriptions,
  subscriptionInvoices,
  member,
  invitation,
  projects,
  files,
  user,
  trialClaims,
  platformAdmins,
} = schema

type SubscriptionInvoiceRow = typeof subscriptionInvoices.$inferSelect

const activeProjectStatuses = ['preparation', 'fabrication', 'delivery'] as const

/**
 * A new tenant starts a Pro trial today. Without `trial` it must pay before it
 * can work: its trial ended before the grace period, so it starts read-only and
 * can still choose a plan and pay. Does nothing when it already has a
 * subscription. `tx` must be scoped to `tenantId`.
 */
export async function ensureSubscription(
  tx: Tx,
  tenantId: string,
  today = todayIn(),
  { trial = true }: { trial?: boolean } = {},
) {
  const trialEndsOn = trial ? addDays(today, TRIAL_DAYS) : addDays(today, -(GRACE_DAYS + 1))
  await tx.insert(subscriptions).values({ tenantId, trialEndsOn }).onConflictDoNothing()
}

/**
 * The subscription of a business a user just created. Each account gets one free
 * trial, on its first business, and keeps that claim when the business is deleted;
 * platform admins are exempt. Returns whether this business got the trial.
 */
export async function startSubscription(
  tx: Tx,
  tenantId: string,
  { userId, exempt = false }: { userId: string; exempt?: boolean },
  today = todayIn(),
) {
  let trial = true
  if (!exempt) {
    const claimed = await tx
      .insert(trialClaims)
      .values({ userId, organizationId: tenantId })
      .onConflictDoNothing()
      .returning({ userId: trialClaims.userId })
    trial = claimed.length > 0
  }
  await ensureSubscription(tx, tenantId, today, { trial })
  return trial
}

/** Whether the next business this user creates gets the free trial. */
export async function trialAvailable(db: Db | Tx, userId: string) {
  const [admin] = await db
    .select({ id: platformAdmins.userId })
    .from(platformAdmins)
    .where(eq(platformAdmins.userId, userId))
  if (admin) return true
  const [claim] = await db
    .select({ id: trialClaims.userId })
    .from(trialClaims)
    .where(eq(trialClaims.userId, userId))
  return !claim
}

/** The tenant id of the current tenant transaction. */
async function tenantOf(tx: Tx) {
  const [row] = await tx
    .execute<{ id: string | null }>(sql`select current_setting('app.tenant_id', true) as id`)
    .then((r) => r.rows)
  if (!row?.id) throw new Error('No tenant in this transaction')
  return row.id
}

/**
 * Holds a per-tenant lock on one plan limit until the transaction ends, so two
 * requests at once can't both pass a check-then-insert limit. Take it right before
 * the check, and only in a transaction that does nothing slow after it.
 */
export async function lockTenantLimit(
  tx: Tx,
  limit: 'storage' | 'active_projects' | 'assistant' | 'email',
) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${limit} || ':' || current_setting('app.tenant_id', true), 0))`,
  )
}

/** The subscription row and what it means today. `tx` must be scoped to `tenantId`. */
export async function loadSubscription(tx: Tx, tenantId: string, today = todayIn()) {
  let [row] = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId))
  if (!row) {
    await ensureSubscription(tx, tenantId, today)
    ;[row] = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId))
  }
  if (!row) throw new Error('loadSubscription: no subscription row')
  const paid = await tx
    .select({
      plan: subscriptionInvoices.plan,
      cycle: subscriptionInvoices.cycle,
      periodStart: subscriptionInvoices.periodStart,
      periodEnd: subscriptionInvoices.periodEnd,
      subtotal: subscriptionInvoices.subtotal,
      addons: subscriptionInvoices.addons,
    })
    .from(subscriptionInvoices)
    .where(
      and(eq(subscriptionInvoices.tenantId, tenantId), eq(subscriptionInvoices.status, 'paid')),
    )
  const state = subscriptionState(
    {
      trialEndsOn: row.trialEndsOn,
      suspended: row.suspendedAt !== null,
      paid: paid.map((p) => ({ ...p, addons: normalizeAddons(p.addons) })),
    },
    today,
  )
  return { subscription: row, state }
}

/** What the tenant uses of its plan's limits. */
export async function subscriptionUsage(tx: Tx, tenantId: string) {
  const [members] = await tx
    .select({ n: count() })
    .from(member)
    .where(eq(member.organizationId, tenantId))
  const [invites] = await tx
    .select({ n: count() })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, tenantId),
        eq(invitation.status, 'pending'),
        gt(invitation.expiresAt, new Date()),
      ),
    )
  const [active] = await tx
    .select({ n: count() })
    .from(projects)
    .where(inArray(projects.status, [...activeProjectStatuses]))
  const [storage] = await tx.select({ bytes: sum(files.size) }).from(files)
  return {
    users: members?.n ?? 0,
    pendingInvites: invites?.n ?? 0,
    activeProjects: active?.n ?? 0,
    storageBytes: Number(storage?.bytes ?? 0),
  }
}

const upgradeHint = 'Upgrade paket di Pengaturan → Langganan.'

/**
 * Refuses another member when the plan's user limit is reached. Pending
 * invitations count, so a tenant can't invite past the limit and accept later.
 */
export async function assertCanAddUser(
  tx: Tx,
  tenantId: string,
  { accepting = false }: { accepting?: boolean } = {},
) {
  const { state } = await loadSubscription(tx, tenantId)
  const usage = await subscriptionUsage(tx, tenantId)
  const limit = plans[state.plan].limits.users
  // Accepting turns a pending invitation into a member; it was already counted.
  const taken = usage.users + (accepting ? 0 : usage.pendingInvites)
  if (taken + 1 > limit) {
    throw new DomainError(
      'plan_limit',
      `Paket ${plans[state.plan].name} maksimal ${limit} pengguna, termasuk undangan yang belum diterima. ${upgradeHint}`,
    )
  }
}

/** Refuses another project in persiapan, fabrikasi or kirim/pasang past the plan's limit. */
export async function assertCanActivateProject(tx: Tx) {
  const tenantId = await tenantOf(tx)
  await lockTenantLimit(tx, 'active_projects')
  const { state } = await loadSubscription(tx, tenantId)
  const limit = plans[state.plan].limits.activeProjects
  if (limit === null) return
  const { activeProjects } = await subscriptionUsage(tx, tenantId)
  if (activeProjects + 1 > limit) {
    throw new DomainError(
      'plan_limit',
      `Paket ${plans[state.plan].name} maksimal ${limit} proyek aktif. Selesaikan atau tutup proyek lain dulu, atau ${upgradeHint.toLowerCase()}`,
    )
  }
}

export const isActiveProjectStatus = (status: string) =>
  (activeProjectStatuses as readonly string[]).includes(status)

/** Refuses an upload that would take the tenant past its storage. */
export async function assertStorageFor(tx: Tx, bytes: number) {
  const tenantId = await tenantOf(tx)
  await lockTenantLimit(tx, 'storage')
  const { state } = await loadSubscription(tx, tenantId)
  const limit = plans[state.plan].limits.storageBytes
  const { storageBytes } = await subscriptionUsage(tx, tenantId)
  if (storageBytes + bytes > limit) {
    throw new DomainError(
      'plan_limit',
      `Storage paket ${plans[state.plan].name} (${formatBytes(limit)}) sudah penuh. ${upgradeHint}`,
    )
  }
}

/** Whether the current tenant's plan includes a module. */
export async function planIncludes(tx: Tx, feature: PlanFeature) {
  const { state } = await loadSubscription(tx, await tenantOf(tx))
  return plans[state.plan].features.includes(feature)
}

export function featureMissing(plan: PlanKey, feature: PlanFeature) {
  if (plans[plan].features.includes(feature)) return null
  return `${planFeatureLabel[feature]} ada di paket ${featurePlans(feature)}. ${upgradeHint}`
}

const invoiceColumns = {
  id: subscriptionInvoices.id,
  number: subscriptionInvoices.number,
  plan: subscriptionInvoices.plan,
  cycle: subscriptionInvoices.cycle,
  addons: subscriptionInvoices.addons,
  periodStart: subscriptionInvoices.periodStart,
  periodEnd: subscriptionInvoices.periodEnd,
  subtotal: subscriptionInvoices.subtotal,
  credit: subscriptionInvoices.credit,
  ppn: subscriptionInvoices.ppn,
  total: subscriptionInvoices.total,
  dueDate: subscriptionInvoices.dueDate,
  status: subscriptionInvoices.status,
  paidAt: subscriptionInvoices.paidAt,
  paidVia: subscriptionInvoices.paidVia,
  paymentUrl: subscriptionInvoices.paymentUrl,
  paymentExpiresAt: subscriptionInvoices.paymentExpiresAt,
  createdAt: subscriptionInvoices.createdAt,
}

export async function openSubscriptionInvoice(tx: Tx) {
  const [open] = await tx
    .select(invoiceColumns)
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.status, 'open'))
    .orderBy(desc(subscriptionInvoices.createdAt))
    .limit(1)
  return open ?? null
}

/** Everything the billing page shows. */
export async function billingOverview(tx: Tx, tenantId: string, today = todayIn()) {
  const { subscription, state } = await loadSubscription(tx, tenantId, today)
  const usage = await subscriptionUsage(tx, tenantId)
  const invoices = await tx
    .select(invoiceColumns)
    .from(subscriptionInvoices)
    .where(inArray(subscriptionInvoices.status, ['open', 'paid']))
    .orderBy(desc(subscriptionInvoices.createdAt))
    .limit(24)
  return {
    today,
    subscription: {
      plan: subscription.plan,
      cycle: subscription.cycle,
      addons: normalizeAddons(subscription.addons),
      trialEndsOn: subscription.trialEndsOn,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      suspendReason: subscription.suspendReason,
    },
    state,
    usage,
    limits: plans[state.plan].limits,
    openInvoice: invoices.find((i) => i.status === 'open') ?? null,
    invoices,
  }
}

/** Voids the open invoices; returns them so their payment links can be closed. */
async function voidOpenInvoices(tx: Tx) {
  return tx
    .update(subscriptionInvoices)
    .set({ status: 'void' })
    .where(eq(subscriptionInvoices.status, 'open'))
    .returning({ gateway: subscriptionInvoices.gateway, gatewayId: subscriptionInvoices.gatewayId })
}

async function insertInvoice(tx: Tx, terms: ReturnType<typeof checkoutTerms>) {
  const [invoice] = await tx
    .insert(subscriptionInvoices)
    .values({
      plan: terms.plan,
      cycle: terms.cycle,
      addons: terms.addons,
      periodStart: terms.periodStart,
      periodEnd: terms.periodEnd,
      subtotal: String(terms.subtotal),
      credit: String(terms.credit),
      ppn: String(terms.ppn),
      total: String(terms.total),
      dueDate: terms.dueDate,
    })
    .returning(invoiceColumns)
  if (!invoice) throw new Error('insertInvoice: no row')
  return invoice
}

/**
 * The tenant picks a plan and cycle: the open invoice is replaced by one for
 * the new choice, which renewals follow from then on.
 */
export async function chooseSubscriptionPlan(
  tx: Tx,
  tenantId: string,
  choice: { plan: PlanKey; cycle: BillingCycle; addons?: readonly AddonKey[] },
  today = todayIn(),
) {
  const { state } = await loadSubscription(tx, tenantId, today)
  if (state.phase === 'suspended') {
    throw new DomainError('forbidden', 'Akun ini ditangguhkan. Hubungi support Fabrikasi.')
  }
  const terms = checkoutTerms(state, choice, today)
  const open = await openSubscriptionInvoice(tx)
  if (
    open &&
    open.plan === terms.plan &&
    open.cycle === terms.cycle &&
    normalizeAddons(open.addons).join() === terms.addons.join() &&
    open.periodStart === terms.periodStart &&
    Number(open.total) === terms.total
  ) {
    return { invoice: open, voided: [] }
  }
  const voided = await voidOpenInvoices(tx)
  await tx
    .update(subscriptions)
    .set({ plan: terms.plan, cycle: terms.cycle, addons: terms.addons, cancelAtPeriodEnd: false })
    .where(eq(subscriptions.tenantId, tenantId))
  const invoice = await insertInvoice(tx, terms)
  if (terms.total === 0) {
    // The old plan's credit pays for all of it: nothing to send to the gateway.
    await markSubscriptionInvoicePaid(tx, tenantId, invoice.id, { paidVia: 'kredit' }, today)
    return { invoice: await getSubscriptionInvoice(tx, invoice.id), voided }
  }
  return { invoice, voided }
}

/**
 * The next period's invoice, made a week before access ends unless the tenant
 * cancelled or already has one open. Used by the daily billing job.
 */
export async function ensureRenewalInvoice(tx: Tx, tenantId: string, today = todayIn()) {
  const { subscription, state } = await loadSubscription(tx, tenantId, today)
  const open = await openSubscriptionInvoice(tx)
  if (open) return open
  if (subscription.cancelAtPeriodEnd || state.readOnly) return null
  if (addDays(today, 7) < state.accessEnd) return null
  const terms = checkoutTerms(
    state,
    {
      plan: subscription.plan,
      cycle: subscription.cycle,
      addons: normalizeAddons(subscription.addons),
    },
    today,
    { renewal: true },
  )
  return insertInvoice(tx, terms)
}

/** Stops renewals (the tenant keeps access until the period ends) or resumes them. */
export async function setSubscriptionCancelled(tx: Tx, tenantId: string, cancel: boolean) {
  await tx
    .update(subscriptions)
    .set({ cancelAtPeriodEnd: cancel })
    .where(eq(subscriptions.tenantId, tenantId))
  return cancel ? voidOpenInvoices(tx) : []
}

export async function getSubscriptionInvoice(tx: Tx, id: string) {
  const [invoice] = await tx
    .select({
      ...invoiceColumns,
      gateway: subscriptionInvoices.gateway,
      gatewayId: subscriptionInvoices.gatewayId,
    })
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.id, id))
  if (!invoice) throw new DomainError('not_found', 'Tagihan tidak ditemukan')
  return invoice
}

export async function savePaymentLink(
  tx: Tx,
  id: string,
  link: { gateway: string; gatewayId: string; url: string; expiresAt: Date },
) {
  await tx
    .update(subscriptionInvoices)
    .set({
      gateway: link.gateway,
      gatewayId: link.gatewayId,
      paymentUrl: link.url,
      paymentExpiresAt: link.expiresAt,
    })
    .where(eq(subscriptionInvoices.id, id))
}

/**
 * Records a payment. Paying twice changes nothing. A tenant that already went
 * read-only starts its period on the day it pays; an upgrade cuts the period
 * it replaced (its unused days were credited).
 */
export async function markSubscriptionInvoicePaid(
  tx: Tx,
  tenantId: string,
  id: string,
  { paidVia, paidAt = new Date() }: { paidVia: string; paidAt?: Date },
  today = todayIn(),
): Promise<SubscriptionInvoiceRow> {
  const [invoice] = await tx
    .select()
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.id, id))
    .for('update')
  if (!invoice) throw new DomainError('not_found', 'Tagihan tidak ditemukan')
  if (invoice.status === 'paid') return invoice

  const { state } = await loadSubscription(tx, tenantId, today)
  let start = invoice.periodStart
  let end = invoice.periodEnd
  if (state.readOnly && start < today) {
    start = today
    end = periodEnd(today, invoice.cycle)
  }
  if (Number(invoice.credit) > 0) {
    await tx
      .update(subscriptionInvoices)
      .set({ periodEnd: addDays(start, -1) })
      .where(
        and(
          eq(subscriptionInvoices.status, 'paid'),
          sql`${subscriptionInvoices.periodStart} < ${start}`,
          sql`${subscriptionInvoices.periodEnd} >= ${start}`,
        ),
      )
    // Periods paid ahead were credited into this upgrade (their full price), so they no
    // longer cover any day: kept as paid, with the end before the start. One paid after
    // this invoice was made wasn't in its credit, so it follows on after the upgrade.
    const ahead = await tx
      .select()
      .from(subscriptionInvoices)
      .where(
        and(
          eq(subscriptionInvoices.status, 'paid'),
          sql`${subscriptionInvoices.id} <> ${id}`,
          sql`${subscriptionInvoices.periodStart} >= ${start}`,
          sql`${subscriptionInvoices.periodEnd} >= ${subscriptionInvoices.periodStart}`,
        ),
      )
      .orderBy(asc(subscriptionInvoices.periodStart))
    let next = addDays(end, 1)
    for (const period of ahead) {
      const credited = period.paidAt !== null && period.paidAt <= invoice.createdAt
      const moved = credited
        ? { periodEnd: addDays(period.periodStart, -1) }
        : { periodStart: next, periodEnd: periodEnd(next, period.cycle) }
      if (!credited) next = addDays(moved.periodEnd, 1)
      await tx.update(subscriptionInvoices).set(moved).where(eq(subscriptionInvoices.id, period.id))
    }
  }
  const [paid] = await tx
    .update(subscriptionInvoices)
    .set({ status: 'paid', paidAt, paidVia, periodStart: start, periodEnd: end })
    .where(eq(subscriptionInvoices.id, id))
    .returning()
  if (!paid) throw new Error('markSubscriptionInvoicePaid: no row')
  const [last] = await tx
    .select({ end: max(subscriptionInvoices.periodEnd) })
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.status, 'paid'))
  await tx
    .update(subscriptions)
    .set({ paidThrough: last?.end ?? end })
    .where(eq(subscriptions.tenantId, tenantId))
  return paid
}

/**
 * Internal bookkeeping, not the tenant's data, and each member's private chats with
 * the assistant, which only that member may read.
 */
const notExported = new Set([
  'notification_cursors',
  'document_counters',
  'quote_links',
  'assistant_conversations',
  'assistant_messages',
  'email_sends',
])

/**
 * Every table of the tenant's data, row by row, for the export a tenant keeps
 * when it leaves (PRD: read-only, export, then deletion). Only tables under
 * RLS, so another tenant's rows can never end up in the file.
 */
export async function exportTenantData(tx: Tx, tenantId: string) {
  const tables = Object.values(schema as Record<string, unknown>)
    .filter((t): t is PgTable => is(t, PgTable))
    .filter(
      (t) =>
        'tenantId' in getTableColumns(t) &&
        getTableConfig(t).policies.length > 0 &&
        !notExported.has(getTableName(t)),
    )
    .sort((a, b) => getTableName(a).localeCompare(getTableName(b)))
  const out: { table: string; rows: Record<string, unknown>[] }[] = []
  for (const table of tables) {
    const rows = (await tx.select().from(table)) as Record<string, unknown>[]
    out.push({
      table: getTableName(table),
      rows: rows.map(({ tenantId: _, ...row }) => row),
    })
  }
  const members = await tx
    .select({ name: user.name, email: user.email, role: member.role, since: member.createdAt })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, tenantId))
    .orderBy(asc(member.createdAt))
  out.unshift({ table: 'members', rows: members })
  return out
}
