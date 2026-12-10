import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, count, desc, eq, gt, inArray } from 'drizzle-orm'
import { can, type Permission } from './permissions'

const { notificationCursors, notifications } = schema

type NotificationKind = (typeof schema.notificationKind.enumValues)[number]

/** What a member must be allowed to see to get each kind of notification. */
const kindPermission = {
  quote_viewed: 'quotes.view',
  quote_accepted: 'quotes.view',
  quote_rejected: 'quotes.view',
  invoice_due_soon: 'invoices.view',
  invoice_overdue: 'invoices.view',
  billing_due: 'billing.manage',
  billing_read_only: 'billing.manage',
  project_issue: 'projects.view',
  lead_received: 'leads.view',
  tax_invoice_due: 'invoices.view',
  asset_service_due: 'assets.view',
} satisfies Record<NotificationKind, Permission>

const visibleKinds = (roles: readonly string[]) =>
  (Object.keys(kindPermission) as NotificationKind[]).filter((k) => can(roles, kindPermission[k]))

type NewNotification = Omit<typeof notifications.$inferInsert, 'id' | 'tenantId' | 'createdAt'>

/** Records something every member of the current tenant should see. */
export async function notify(tx: Tx, notification: NewNotification) {
  await tx.insert(notifications).values(notification)
}

/** Newest notifications, each marked unread when it came after the user last opened the list. */
export async function listNotifications(
  tx: Tx,
  { userId, roles }: { userId: string; roles: readonly string[] },
  limit = 20,
) {
  const kinds = visibleKinds(roles)
  if (kinds.length === 0) return { items: [], unreadCount: 0 }
  const visible = inArray(notifications.kind, kinds)
  const [cursor] = await tx
    .select({ seenAt: notificationCursors.seenAt })
    .from(notificationCursors)
    .where(eq(notificationCursors.userId, userId))
  const seenAt = cursor?.seenAt

  const items = await tx
    .select({
      id: notifications.id,
      kind: notifications.kind,
      title: notifications.title,
      body: notifications.body,
      quoteId: notifications.quoteId,
      invoiceId: notifications.invoiceId,
      projectId: notifications.projectId,
      leadId: notifications.leadId,
      assetId: notifications.assetId,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(visible)
    .orderBy(desc(notifications.createdAt))
    .limit(limit)
  const [unread] = await tx
    .select({ count: count() })
    .from(notifications)
    .where(and(visible, seenAt ? gt(notifications.createdAt, seenAt) : undefined))

  return {
    items: items.map((n) => ({ ...n, unread: !seenAt || n.createdAt > seenAt })),
    unreadCount: unread?.count ?? 0,
  }
}

export async function markNotificationsSeen(tx: Tx, userId: string) {
  const seenAt = new Date()
  await tx
    .insert(notificationCursors)
    .values({ userId, seenAt })
    .onConflictDoUpdate({
      target: [notificationCursors.tenantId, notificationCursors.userId],
      set: { seenAt },
    })
}
