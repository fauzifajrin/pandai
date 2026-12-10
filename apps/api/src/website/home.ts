import { schema } from '@fabrikasi/db'
import { eq } from 'drizzle-orm'
import { db } from '../db'
import { env } from '../env'

/** The tenant whose website is this server's home page (`HOME_SITE`), if any. */
export async function homeTenantId(): Promise<string | null> {
  if (!env.HOME_SITE) return null
  const [org] = await db
    .select({ id: schema.organization.id })
    .from(schema.organization)
    .where(eq(schema.organization.slug, env.HOME_SITE))
  return org?.id ?? null
}
