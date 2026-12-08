// Tenant isolation: the guarantee every business table must keep.
// Runs against a real Postgres as the runtime role `app_user`.
import { randomUUID } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, withTenant } from '../src'
import { customers, organization } from '../src/schema'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))

const tenantA = `test-a-${randomUUID()}`
const tenantB = `test-b-${randomUUID()}`

beforeAll(async () => {
  await admin.insert(organization).values([
    { id: tenantA, name: 'Tenant A', slug: tenantA },
    { id: tenantB, name: 'Tenant B', slug: tenantB },
  ])
  await withTenant(app, tenantA, (tx) => tx.insert(customers).values({ name: 'Customer milik A' }))
})

afterAll(async () => {
  await admin.delete(organization).where(inArray(organization.id, [tenantA, tenantB]))
  await app.$client.end()
  await admin.$client.end()
})

describe('row-level security', () => {
  it('runs as a role that cannot bypass RLS', async () => {
    const res = await app.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    )
    expect(res.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false })
  })

  it('fills tenant_id from the transaction', async () => {
    const rows = await withTenant(app, tenantA, (tx) => tx.select().from(customers))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.tenantId).toBe(tenantA)
  })

  it('hides other tenants’ rows', async () => {
    const rows = await withTenant(app, tenantB, (tx) => tx.select().from(customers))
    expect(rows).toHaveLength(0)
  })

  it('shows nothing when no tenant is set', async () => {
    const rows = await app.select().from(customers)
    expect(rows).toHaveLength(0)
  })

  it('rejects writing a row for another tenant', async () => {
    await expect(
      withTenant(app, tenantB, (tx) =>
        tx.insert(customers).values({ tenantId: tenantA, name: 'Sisipan ke A' }),
      ),
    ).rejects.toThrow()
  })

  it('cannot update or delete another tenant’s rows', async () => {
    const updated = await withTenant(app, tenantB, (tx) =>
      tx.update(customers).set({ name: 'Diubah B' }).returning(),
    )
    const deleted = await withTenant(app, tenantB, (tx) => tx.delete(customers).returning())
    expect(updated).toHaveLength(0)
    expect(deleted).toHaveLength(0)

    const still = await withTenant(app, tenantA, (tx) =>
      tx.select().from(customers).where(eq(customers.name, 'Customer milik A')),
    )
    expect(still).toHaveLength(1)
  })

  it('does not leak the tenant to the next query on the pool', async () => {
    await withTenant(app, tenantA, (tx) => tx.select().from(customers))
    const res = await app.execute<{ t: string | null }>(
      sql`select nullif(current_setting('app.tenant_id', true), '') as t`,
    )
    expect(res.rows[0]?.t).toBeNull()
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

describe('schema guard', () => {
  it('protects every table that has a tenant_id with RLS and a policy', async () => {
    const res = await admin.execute<{ table: string; rls: boolean; policies: number }>(sql`
      select c.relname as table, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from information_schema.columns col
      join pg_class c on c.relname = col.table_name
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = col.table_schema
      where col.table_schema = 'public' and col.column_name = 'tenant_id' and c.relkind = 'r'
    `)
    expect(res.rows.length).toBeGreaterThan(0)
    const unprotected = res.rows.filter((r) => !r.rls || r.policies === 0).map((r) => r.table)
    expect(unprotected).toEqual([])
  })
})
