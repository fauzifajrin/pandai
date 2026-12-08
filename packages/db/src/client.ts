import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

export function createDb(url: string) {
  const pool = new Pool({ connectionString: url })
  return drizzle({ client: pool, schema })
}

export type Db = ReturnType<typeof createDb>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** Who is acting in a tenant transaction, recorded in the audit log. */
export interface Actor {
  id: string
  name: string
  /** A platform admin working inside the tenant with its permission. */
  impersonatorId?: string | null
}

/**
 * Runs `fn` in a transaction scoped to one tenant. Every query inside it is
 * filtered by RLS; the setting ends with the transaction, so a pooled
 * connection never leaks the tenant to the next request. Without an actor,
 * changes are logged as made by the system (jobs, the public quote link).
 */
export async function withTenant<T>(
  db: Db,
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
  actor?: Actor,
) {
  if (!tenantId) throw new Error('withTenant: tenantId is required')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true),
      set_config('app.user_id', ${actor?.id ?? ''}, true),
      set_config('app.user_name', ${actor?.name ?? ''}, true),
      set_config('app.impersonator_id', ${actor?.impersonatorId ?? ''}, true)`)
    return fn(tx)
  })
}
