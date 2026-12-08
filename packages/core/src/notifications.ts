import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { count, desc, eq, gt } from 'drizzle-orm'

const { notificationCursors, notifications } = schema

type NewNotification = Omit<typeof notifications.$inferInsert, 'id' | 'tenantId' | 'createdAt'>

/** Records something every member of the current tenant should see. */
export async function notify(tx: Tx, notification: NewNotification) {
  await tx.insert(notifications).values(notification)
}

/** Newest notifications, each marked unread when it came after the user last opened the list. */
export async function listNotifications(tx: Tx, userId: string, limit = 20) {
  const [cursor] = await tx
    .select({ seenAt: notificationCursors.seenAt })
    .from(notificationCursors)
    .where(eq(notificationCursors.userId, userId))
  const seenAt = cursor?.seenAt

  const [items, [unread]] = await Promise.all([
    tx
      .select({
        id: notifications.id,
        kind: notifications.kind,
        title: notifications.title,
        body: notifications.body,
        quoteId: notifications.quoteId,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .orderBy(desc(notifications.createdAt))
      .limit(limit),
    tx
      .select({ count: count() })
      .from(notifications)
      .where(seenAt ? gt(notifications.createdAt, seenAt) : undefined),
  ])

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
