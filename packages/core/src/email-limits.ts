// Limits on email a tenant sends through the platform's sender, so a sign-up
// can't use it to send spam under the platform's name. Counted in Postgres so a
// restart doesn't reset them.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { asc, eq, gte } from 'drizzle-orm'
import { lockTenantLimit } from './billing'
import { DomainError } from './errors'
import { todayIn } from './numbering'

const { emailSends } = schema

const MINUTE = 60_000

/**
 * The tenant limits count addresses (To and Cc), since that is what spam is made
 * of; one member's limit counts sends, so a burst of clicks is caught.
 */
export const emailLimits = {
  tenantPerHour: 30,
  tenantPerDay: 200,
  userSends: 10,
  userWindowMinutes: 10,
} as const

type Row = { userId: string | null; recipients: number; createdAt: Date }

/** When enough of `rows` (oldest first) has left `windowMs` for `need` more to fit under `limit`. */
function freeAt(
  rows: Row[],
  need: number,
  limit: number,
  windowMs: number,
  weight: (r: Row) => number,
) {
  let used = rows.reduce((n, r) => n + weight(r), 0)
  if (used + need <= limit) return null
  for (const r of rows) {
    used -= weight(r)
    if (used + need <= limit) return new Date(r.createdAt.getTime() + windowMs)
  }
  return new Date(Date.now() + windowMs)
}

const clock = (d: Date) =>
  new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)

/** "pukul 14.35", or "besok pukul 09.10" when that is another day in Jakarta. */
export function retryWhen(at: Date, now = new Date()) {
  const day = todayIn('Asia/Jakarta', at)
  if (day === todayIn('Asia/Jakarta', now)) return `pukul ${clock(at)}`
  const tomorrow = todayIn('Asia/Jakarta', new Date(now.getTime() + 24 * 60 * MINUTE))
  return `${day === tomorrow ? 'besok' : day} pukul ${clock(at)}`
}

/**
 * Counts an email against the limits before it is sent, or refuses it with when
 * it can be sent. Holds the tenant's email lock until the transaction ends, so
 * sends at the same moment can't both slip under a limit. Returns the record's
 * id, for `releaseEmailSend` when the send then fails.
 */
export async function reserveEmailSend(
  tx: Tx,
  { userId, recipients }: { userId: string; recipients: number },
  now = new Date(),
) {
  await lockTenantLimit(tx, 'email')
  const day = 24 * 60 * MINUTE
  const rows: Row[] = await tx
    .select({
      userId: emailSends.userId,
      recipients: emailSends.recipients,
      createdAt: emailSends.createdAt,
    })
    .from(emailSends)
    .where(gte(emailSends.createdAt, new Date(now.getTime() - day)))
    .orderBy(asc(emailSends.createdAt))

  const hourAgo = now.getTime() - 60 * MINUTE
  const userWindow = emailLimits.userWindowMinutes * MINUTE
  const mine = rows.filter(
    (r) => r.userId === userId && r.createdAt.getTime() > now.getTime() - userWindow,
  )
  const refusals = [
    {
      at: freeAt(mine, 1, emailLimits.userSends, userWindow, () => 1),
      why: `kamu sudah mengirim ${emailLimits.userSends} email dalam ${emailLimits.userWindowMinutes} menit`,
    },
    {
      at: freeAt(
        rows.filter((r) => r.createdAt.getTime() > hourAgo),
        recipients,
        emailLimits.tenantPerHour,
        60 * MINUTE,
        (r) => r.recipients,
      ),
      why: `usaha ini sudah mencapai ${emailLimits.tenantPerHour} alamat email per jam`,
    },
    {
      at: freeAt(rows, recipients, emailLimits.tenantPerDay, day, (r) => r.recipients),
      why: `usaha ini sudah mencapai ${emailLimits.tenantPerDay} alamat email per 24 jam`,
    },
  ].filter((r): r is { at: Date; why: string } => r.at !== null)

  if (refusals.length > 0) {
    const last = refusals.reduce((a, b) => (b.at > a.at ? b : a))
    throw new DomainError(
      'rate_limited',
      `Batas kirim email tercapai: ${last.why}. Coba kirim lagi ${retryWhen(last.at, now)}.`,
    )
  }

  const [row] = await tx
    .insert(emailSends)
    .values({ userId, recipients, createdAt: now })
    .returning({ id: emailSends.id })
  if (!row) throw new Error('email_sends insert returned nothing')
  return row.id
}

/** Gives back a reservation whose email could not be sent. */
export async function releaseEmailSend(tx: Tx, id: string) {
  await tx.delete(emailSends).where(eq(emailSends.id, id))
}
