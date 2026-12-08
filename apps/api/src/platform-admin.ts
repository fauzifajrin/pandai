// Grants or removes the platform admin role from the server:
//   pnpm --filter @fabrikasi/api platform-admin someone@example.com [--remove]
// The app itself can't change who is a platform admin.
import { createDb, schema } from '@fabrikasi/db'
import { eq } from 'drizzle-orm'
import { env } from './env'

const [email, flag] = process.argv.slice(2)
if (!email || (flag && flag !== '--remove')) {
  console.error('Usage: platform-admin <email> [--remove]')
  process.exit(1)
}
if (!env.DATABASE_URL_ADMIN) throw new Error('DATABASE_URL_ADMIN is required')

const db = createDb(env.DATABASE_URL_ADMIN)
const [user] = await db
  .select({ id: schema.user.id, name: schema.user.name })
  .from(schema.user)
  .where(eq(schema.user.email, email.toLowerCase()))
if (!user) {
  console.error(`No user with email ${email}. Sign up first, then run this again.`)
  process.exit(1)
}
if (flag === '--remove') {
  await db.delete(schema.platformAdmins).where(eq(schema.platformAdmins.userId, user.id))
  console.log(`${user.name} <${email}> is no longer a platform admin`)
} else {
  await db.insert(schema.platformAdmins).values({ userId: user.id }).onConflictDoNothing()
  console.log(`${user.name} <${email}> is a platform admin`)
}
await db.$client.end()
