// The audit log (PRD: "siapa mengubah apa dan kapan, dengan diff"). Business
// tables are logged by a database trigger; team changes are logged here.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, desc, eq, type SQL, sql } from 'drizzle-orm'
import type { AuditQuery } from './schemas'

const { auditLog } = schema

export interface AuditEntry {
  actor: { id: string; name: string; impersonatorId?: string | null } | null
  action: 'insert' | 'update' | 'delete'
  entity: string
  entityId: string | null
  label: string | null
  changes: Record<string, unknown>
}

/** Whoever `withTenant` says is acting in this transaction, as the trigger sees them. */
export async function transactionActor(tx: Tx): Promise<AuditEntry['actor']> {
  const { rows } = await tx.execute<{ id: string; name: string; impersonator: string }>(
    sql`select current_setting('app.user_id', true) as id,
      current_setting('app.user_name', true) as name,
      current_setting('app.impersonator_id', true) as impersonator`,
  )
  const [row] = rows
  if (!row?.id) return null
  return { id: row.id, name: row.name, impersonatorId: row.impersonator || null }
}

/** Logs a change the database trigger doesn't see, such as a member's new role. */
export async function recordAudit(tx: Tx, entry: AuditEntry) {
  await tx.insert(auditLog).values({
    actorId: entry.actor?.id ?? null,
    actorName: entry.actor?.name ?? null,
    impersonatorId: entry.actor?.impersonatorId ?? null,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId,
    label: entry.label,
    changes: entry.changes,
  })
}

const pageSize = 50

/**
 * Newest first, 50 at a time. `before` is the cursor of the last row shown:
 * its exact time and id, since one transaction writes several rows at once.
 */
export async function listAudit(tx: Tx, query: AuditQuery) {
  const filters: SQL[] = []
  if (query.entity) filters.push(eq(auditLog.entity, query.entity))
  if (query.entityId) filters.push(eq(auditLog.entityId, query.entityId))
  if (query.actor) filters.push(eq(auditLog.actorId, query.actor))
  if (query.before) {
    const [at, id] = query.before.split('|')
    filters.push(sql`(${auditLog.at}, ${auditLog.id}) < (${at}::timestamptz, ${id}::uuid)`)
  }
  const rows = await tx
    .select({
      id: auditLog.id,
      at: auditLog.at,
      cursor: sql<string>`${auditLog.at}::text || '|' || ${auditLog.id}`,
      actorId: auditLog.actorId,
      actorName: auditLog.actorName,
      impersonatorId: auditLog.impersonatorId,
      action: auditLog.action,
      entity: auditLog.entity,
      entityId: auditLog.entityId,
      label: auditLog.label,
      changes: auditLog.changes,
    })
    .from(auditLog)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(pageSize + 1)
  // People who appear in the log, for the filter.
  const actors = await tx
    .select({ id: auditLog.actorId, name: sql<string>`max(${auditLog.actorName})` })
    .from(auditLog)
    .where(sql`${auditLog.actorId} is not null`)
    .groupBy(auditLog.actorId)
  const page = rows.slice(0, pageSize)
  return {
    rows: page.map(({ cursor: _cursor, ...r }) => ({ ...r, at: r.at.toISOString() })),
    next: rows.length > pageSize ? (page.at(-1)?.cursor ?? null) : null,
    actors: actors
      .filter((a): a is { id: string; name: string } => a.id !== null)
      .sort((a, b) => a.name.localeCompare(b.name, 'id')),
  }
}
export type AuditList = Awaited<ReturnType<typeof listAudit>>
