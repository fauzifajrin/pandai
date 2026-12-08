// Daily subscription billing: the next period's invoice a week before access
// ends, reminders a week, three days and on the day it ends, and a notice when
// the tenant turns read-only. In-app for the owner, plus email.
import {
  can,
  ensureRenewalInvoice,
  formatLongDate,
  formatRupiah,
  loadSubscription,
  notify,
  todayIn,
} from '@fabrikasi/core'
import {
  GRACE_DAYS,
  type ReminderLevel,
  reminderLevel,
  reminderOrder,
  type SubscriptionState,
} from '@fabrikasi/core/plans'
import { schema, withTenant } from '@fabrikasi/db'
import { eq, inArray } from 'drizzle-orm'
import { db } from './db'
import { sendEmail } from './email'
import { env } from './env'

/** Whether `level` for this access end is new since the last reminder (`{accessEnd}:{level}`). */
export function reminderDue(last: string | null, accessEnd: string, level: ReminderLevel) {
  if (!last) return true
  const [lastEnd, lastLevel] = last.split(':')
  if (lastEnd !== accessEnd) return true
  return reminderOrder.indexOf(level) > reminderOrder.indexOf(lastLevel as ReminderLevel)
}

export function billingReminder(
  level: ReminderLevel,
  state: SubscriptionState,
  invoice: { number: string; total: string } | null,
) {
  const ends = formatLongDate(state.accessEnd)
  const what = state.phase === 'trial' ? 'Masa coba' : 'Langganan'
  const bill = invoice ? `Tagihan ${invoice.number} sebesar ${formatRupiah(invoice.total)}.` : ''
  switch (level) {
    case 'h7':
    case 'h3':
      return {
        title: `${what} berakhir ${ends}`,
        body: `${bill} Bayar sebelum tanggal itu supaya semua tetap bisa dipakai.`.trim(),
      }
    case 'h0':
      return {
        title: `${what} berakhir hari ini`,
        body: `${bill} Kalau belum dibayar sampai ${formatLongDate(state.graceEnd)} (${GRACE_DAYS} hari), akun jadi baca saja.`.trim(),
      }
    case 'read_only':
      return {
        title: 'Akun sekarang baca saja',
        body: `Langganan sudah berakhir. Bayar tagihan untuk lanjut, atau ekspor data sebelum dihapus pada ${formatLongDate(state.deleteOn)}.`,
      }
  }
}

/** `tenantIds` limits the run, for tests. */
export async function runBillingCycle(
  today = todayIn(),
  { tenantIds }: { tenantIds?: string[] } = {},
) {
  const tenants = await db
    .select({ id: schema.organization.id, name: schema.organization.name })
    .from(schema.organization)
    .where(tenantIds ? inArray(schema.organization.id, tenantIds) : undefined)
  let sent = 0
  for (const tenant of tenants) {
    const reminder = await withTenant(db, tenant.id, async (tx) => {
      const { state: before } = await loadSubscription(tx, tenant.id, today)
      if (before.phase === 'suspended') return null
      const invoice = await ensureRenewalInvoice(tx, tenant.id, today)
      const { subscription, state } = await loadSubscription(tx, tenant.id, today)
      const level =
        state.phase === 'read_only'
          ? 'read_only'
          : invoice
            ? reminderLevel(state.accessEnd, today)
            : null
      if (!level || !reminderDue(subscription.lastReminder, state.accessEnd, level)) return null
      await tx
        .update(schema.subscriptions)
        .set({ lastReminder: `${state.accessEnd}:${level}` })
        .where(eq(schema.subscriptions.tenantId, tenant.id))
      const message = billingReminder(level, state, invoice)
      await notify(tx, {
        kind: level === 'read_only' ? 'billing_read_only' : 'billing_due',
        ...message,
      })
      return message
    })
    if (!reminder) continue
    sent++
    const members = await db
      .select({ email: schema.user.email, role: schema.member.role })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(eq(schema.member.organizationId, tenant.id))
    const to = members
      .filter((m) =>
        can(
          m.role.split(',').map((r) => r.trim()),
          'billing.manage',
        ),
      )
      .map((m) => m.email)
    await sendEmail({
      to,
      subject: `${reminder.title} · ${tenant.name}`,
      text: [reminder.body, '', `Buka langganan: ${env.BETTER_AUTH_URL}/pengaturan/langganan`].join(
        '\n',
      ),
    })
  }
  return sent
}
