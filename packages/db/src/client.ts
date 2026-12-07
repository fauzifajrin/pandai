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

/**
 * Runs `fn` in a transaction scoped to one tenant. Every query inside it is
 * filtered by RLS; the setting ends with the transaction, so a pooled
 * connection never leaks the tenant to the next request.
 */
export async function withTenant<T>(db: Db, tenantId: string, fn: (tx: Tx) => Promise<T>) {
  if (!tenantId) throw new Error('withTenant: tenantId is required')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`)
    return fn(tx)
  })
}
