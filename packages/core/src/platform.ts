// The platform's own back office: every tenant with its subscription, suspend,
// trial extensions, confirming bank transfers, support access with the
// tenant's permission, and deleting a tenant after the retention period.
import { type Actor, type Db, schema, type Tx, withTenant } from '@fabrikasi/db'
import { and, desc, eq, sql } from 'drizzle-orm'
import { recordAudit } from './audit'
import { loadSubscription, markSubscriptionInvoicePaid, subscriptionUsage } from './billing'
import { DomainError } from './errors'
import { addDays, todayIn } from './numbering'
import { type BillingCycle, type PlanKey, type SubscriptionState, subscriptionState } from './plans'

const { platformAdmins, subscriptions, subscriptionInvoices, supportSessions, session, files } =
  schema

/** How long one support visit lasts at most, inside the tenant's permission. */
export const SUPPORT_SESSION_HOURS = 8

export async function isPlatformAdmin(db: Db, userId: string) {
  const [row] = await db
    .select({ userId: platformAdmins.userId })
    .from(platformAdmins)
    .where(eq(platformAdmins.userId, userId))
  return Boolean(row)
}

type TenantRow = {
  id: string
  name: string
  created_at: string | Date
  members: number | string
  owner_email: string | null
  plan: PlanKey | null
  cycle: BillingCycle | null
  trial_ends_on: string | null
  paid_through: string | null
  cancel_at_period_end: boolean | null
  suspended_at: string | Date | null
  suspend_reason: string | null
  support_access_until: string | Date | null
}

const iso = (value: string | Date | null) => (value === null ? null : new Date(value).toISOString())

/** The subscription state from the list's columns: the paid-through date stands for the paid periods. */
function rowState(r: TenantRow, today: string): SubscriptionState | null {
  if (!r.trial_ends_on || !r.plan || !r.cycle) return null
  const paid = r.paid_through
    ? [
        {
          plan: r.plan,
          cycle: r.cycle,
          periodStart: '1970-01-01',
          periodEnd: r.paid_through,
          subtotal: '0',
          addons: [],
        },
      ]
    : []
  return subscriptionState(
    { trialEndsOn: r.trial_ends_on, suspended: r.suspended_at !== null, paid },
    today,
  )
}

/** Every tenant, newest first. Only answers for a platform admin. */
export async function listPlatformTenants(db: Db, adminId: string, today = todayIn()) {
  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.platform_admin', ${adminId}, true)`)
    const result = await tx.execute<TenantRow>(sql`
      select id, name, created_at, members, owner_email, plan, cycle,
        trial_ends_on::text as trial_ends_on, paid_through::text as paid_through,
        cancel_at_period_end, suspended_at, suspend_reason, support_access_until
      from platform_tenants()`)
    return result.rows
  })
  const now = Date.now()
  return rows.map((r) => {
    const supportUntil = iso(r.support_access_until)
    return {
      id: r.id,
      name: r.name,
      createdAt: iso(r.created_at) ?? '',
      members: Number(r.members),
      ownerEmail: r.owner_email,
      plan: r.plan,
      cycle: r.cycle,
      trialEndsOn: r.trial_ends_on,
      paidThrough: r.paid_through,
      cancelAtPeriodEnd: r.cancel_at_period_end ?? false,
      suspendReason: r.suspend_reason,
      supportAccessUntil: supportUntil && Date.parse(supportUntil) > now ? supportUntil : null,
      state: rowState(r, today),
    }
  })
}

export type PlatformTenant = Awaited<ReturnType<typeof listPlatformTenants>>[number]

/** One tenant with its usage and invoices. */
export async function platformTenant(db: Db, adminId: string, tenantId: string, today = todayIn()) {
  const tenant = (await listPlatformTenants(db, adminId, today)).find((t) => t.id === tenantId)
  if (!tenant) throw new DomainError('not_found', 'Tenant tidak ditemukan')
  return withTenant(db, tenantId, async (tx) => {
    const { state } = await loadSubscription(tx, tenantId, today)
    const usage = await subscriptionUsage(tx, tenantId)
    const invoices = await tx
      .select({
        id: subscriptionInvoices.id,
        number: subscriptionInvoices.number,
        plan: subscriptionInvoices.plan,
        cycle: subscriptionInvoices.cycle,
        periodStart: subscriptionInvoices.periodStart,
        periodEnd: subscriptionInvoices.periodEnd,
        total: subscriptionInvoices.total,
        dueDate: subscriptionInvoices.dueDate,
        status: subscriptionInvoices.status,
        paidAt: subscriptionInvoices.paidAt,
        paidVia: subscriptionInvoices.paidVia,
      })
      .from(subscriptionInvoices)
      .orderBy(desc(subscriptionInvoices.createdAt))
      .limit(24)
    return {
      ...tenant,
      state,
      usage,
      invoices,
      // Past the retention period, the data may be deleted.
      purgeable: state.phase === 'read_only' && today >= state.deleteOn,
    }
  })
}

/** A platform admin acting in a tenant: logged under their name, marked as the platform. */
export const platformActor = (admin: { id: string; name: string }): Actor => ({
  id: admin.id,
  name: `${admin.name} (admin platform)`,
  impersonatorId: admin.id,
})

export async function setTenantSuspended(
  db: Db,
  admin: { id: string; name: string },
  tenantId: string,
  suspend: { reason: string } | null,
) {
  await withTenant(
    db,
    tenantId,
    async (tx) => {
      await loadSubscription(tx, tenantId)
      await tx
        .update(subscriptions)
        .set(
          suspend
            ? { suspendedAt: new Date(), suspendReason: suspend.reason }
            : { suspendedAt: null, suspendReason: null },
        )
        .where(eq(subscriptions.tenantId, tenantId))
      // Support visits end with a suspension.
      if (suspend)
        await tx.delete(supportSessions).where(eq(supportSessions.organizationId, tenantId))
    },
    platformActor(admin),
  )
}

/** Adds days to the trial, counting from today if it already ended. */
export async function extendTrial(
  db: Db,
  admin: { id: string; name: string },
  tenantId: string,
  days: number,
  today = todayIn(),
) {
  await withTenant(
    db,
    tenantId,
    async (tx) => {
      const { subscription } = await loadSubscription(tx, tenantId, today)
      // The later of the two dates (YYYY-MM-DD sorts as text).
      const from = [subscription.trialEndsOn, today].sort()[1] ?? today
      await tx
        .update(subscriptions)
        .set({ trialEndsOn: addDays(from, days) })
        .where(eq(subscriptions.tenantId, tenantId))
    },
    platformActor(admin),
  )
}

/** A bank transfer the platform received for a subscription invoice. */
export async function confirmTransfer(
  db: Db,
  admin: { id: string; name: string },
  tenantId: string,
  invoiceId: string,
) {
  return withTenant(
    db,
    tenantId,
    (tx) => markSubscriptionInvoicePaid(tx, tenantId, invoiceId, { paidVia: 'transfer' }),
    platformActor(admin),
  )
}

/**
 * Deletes a tenant whose retention period has passed: every row goes with the
 * organization. Returns the storage keys of its files for the caller to remove.
 */
export async function purgeTenant(db: Db, adminId: string, tenantId: string, today = todayIn()) {
  const detail = await platformTenant(db, adminId, tenantId, today)
  if (!detail.purgeable) {
    throw new DomainError(
      'invalid_state',
      'Data baru boleh dihapus setelah masa retensi 90 hari sejak akun jadi baca saja',
    )
  }
  const keys = await withTenant(db, tenantId, async (tx) =>
    (await tx.select({ key: files.storageKey }).from(files)).map((f) => f.key),
  )
  await db.delete(schema.organization).where(eq(schema.organization.id, tenantId))
  return keys
}

// Support access ---------------------------------------------------------

/** The tenant lets support in for `hours`, or (0) withdraws that and ends visits now. */
export async function setSupportAccess(tx: Tx, tenantId: string, hours: number) {
  const until = hours > 0 ? new Date(Date.now() + hours * 60 * 60 * 1000) : null
  await loadSubscription(tx, tenantId)
  await tx
    .update(subscriptions)
    .set({ supportAccessUntil: until })
    .where(eq(subscriptions.tenantId, tenantId))
  if (!until) await tx.delete(supportSessions).where(eq(supportSessions.organizationId, tenantId))
  return until
}

/** The support visit this sign-in session has in the tenant, if still running. */
export async function activeSupportSession(
  db: Db,
  { sessionId, tenantId, userId }: { sessionId: string; tenantId: string; userId: string },
) {
  const [row] = await db
    .select({ endsAt: supportSessions.endsAt })
    .from(supportSessions)
    .innerJoin(platformAdmins, eq(platformAdmins.userId, supportSessions.adminUserId))
    .where(
      and(
        eq(supportSessions.sessionId, sessionId),
        eq(supportSessions.organizationId, tenantId),
        eq(supportSessions.adminUserId, userId),
        sql`${supportSessions.endsAt} > now()`,
      ),
    )
  return row ?? null
}

/**
 * A platform admin enters a tenant that gave permission: the sign-in session
 * switches to it until the permission or the visit ends. Logged in the tenant.
 */
export async function enterTenant(
  db: Db,
  admin: { id: string; name: string },
  sessionId: string,
  tenantId: string,
) {
  return withTenant(
    db,
    tenantId,
    async (tx) => {
      const { subscription } = await loadSubscription(tx, tenantId)
      const until = subscription.supportAccessUntil
      if (!until || until.getTime() <= Date.now()) {
        throw new DomainError('forbidden', 'Tenant ini belum memberi izin akses untuk tim support')
      }
      const endsAt = new Date(
        Math.min(until.getTime(), Date.now() + SUPPORT_SESSION_HOURS * 60 * 60 * 1000),
      )
      await tx
        .insert(supportSessions)
        .values({ sessionId, organizationId: tenantId, adminUserId: admin.id, endsAt })
        .onConflictDoUpdate({
          target: supportSessions.sessionId,
          set: { organizationId: tenantId, adminUserId: admin.id, endsAt, startedAt: new Date() },
        })
      await tx
        .update(session)
        .set({ activeOrganizationId: tenantId })
        .where(eq(session.id, sessionId))
      await recordAudit(tx, {
        actor: platformActor(admin),
        action: 'insert',
        entity: 'support_access',
        entityId: sessionId,
        label: admin.name,
        changes: { until: endsAt.toISOString() },
      })
      return { endsAt }
    },
    platformActor(admin),
  )
}

/** Ends the visit: the session no longer points at the tenant. */
export async function leaveTenant(db: Db, admin: { id: string; name: string }, sessionId: string) {
  const [visit] = await db
    .delete(supportSessions)
    .where(eq(supportSessions.sessionId, sessionId))
    .returning({ tenantId: supportSessions.organizationId })
  await db.update(session).set({ activeOrganizationId: null }).where(eq(session.id, sessionId))
  if (!visit) return
  await withTenant(
    db,
    visit.tenantId,
    (tx) =>
      recordAudit(tx, {
        actor: platformActor(admin),
        action: 'delete',
        entity: 'support_access',
        entityId: sessionId,
        label: admin.name,
        changes: {},
      }),
    platformActor(admin),
  )
}
