// Daily due-date reminders (FR-INV-6): in-app notifications in every tenant,
// plus one email per tenant to the members who handle invoices.
import {
  can,
  createAssetReminders,
  createInvoiceReminders,
  createTaxInvoiceReminders,
  formatLongDate,
  formatRupiah,
  todayIn,
} from '@fabrikasi/core'
import { schema, withTenant } from '@fabrikasi/db'
import { eq } from 'drizzle-orm'
import { db } from './db'
import { sendEmail } from './email'
import { env } from './env'

type Reminder = Awaited<ReturnType<typeof createInvoiceReminders>>[number]

export function reminderEmail(companyName: string, reminders: Reminder[]) {
  const overdue = reminders.filter((r) => r.kind === 'invoice_overdue')
  const dueSoon = reminders.filter((r) => r.kind === 'invoice_due_soon')
  const line = (r: Reminder) =>
    `- ${r.number} · ${r.customerName} · sisa ${formatRupiah(r.balance)} · ${
      r.kind === 'invoice_overdue'
        ? `lewat ${r.days} hari`
        : `jatuh tempo ${formatLongDate(r.dueDate)}`
    }`
  const sections = [
    overdue.length ? ['Sudah lewat jatuh tempo:', ...overdue.map(line)].join('\n') : '',
    dueSoon.length ? ['Segera jatuh tempo:', ...dueSoon.map(line)].join('\n') : '',
  ].filter(Boolean)
  return {
    subject: `${reminders.length} tagihan perlu ditindaklanjuti · ${companyName}`,
    text: [
      `Pengingat tagihan untuk ${companyName}.`,
      '',
      ...sections.flatMap((s) => [s, '']),
      `Buka daftar invoice: ${env.BETTER_AUTH_URL}/invoice`,
    ].join('\n'),
  }
}

export async function runInvoiceReminders(today = todayIn()) {
  const tenants = await db
    .select({ id: schema.organization.id, name: schema.organization.name })
    .from(schema.organization)
  let created = 0
  for (const tenant of tenants) {
    const reminders = await withTenant(db, tenant.id, (tx) => createInvoiceReminders(tx, today))
    if (reminders.length === 0) continue
    created += reminders.length
    const members = await db
      .select({ email: schema.user.email, role: schema.member.role })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(eq(schema.member.organizationId, tenant.id))
    const to = members
      .filter((m) =>
        can(
          m.role.split(',').map((r) => r.trim()),
          'invoices.edit',
        ),
      )
      .map((m) => m.email)
    await sendEmail({ to, ...reminderEmail(tenant.name, reminders) })
  }
  return created
}

/** From the 15th to the 20th: a bell reminder in every tenant whose last-month faktur aren't all in Coretax. */
export async function runTaxInvoiceReminders(today = todayIn()) {
  const tenants = await db.select({ id: schema.organization.id }).from(schema.organization)
  let created = 0
  for (const tenant of tenants) {
    const reminder = await withTenant(db, tenant.id, (tx) => createTaxInvoiceReminders(tx, today))
    if (reminder) created++
  }
  return created
}

/** Daily: a bell reminder in every tenant with equipment services or renewals coming up or due. */
export async function runAssetReminders(today = todayIn()) {
  const tenants = await db.select({ id: schema.organization.id }).from(schema.organization)
  let created = 0
  for (const tenant of tenants) {
    const reminder = await withTenant(db, tenant.id, (tx) => createAssetReminders(tx, today))
    if (reminder) created++
  }
  return created
}
