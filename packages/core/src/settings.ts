import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { eq, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { defaultDocumentCode } from './numbering'

const { documentCounters, organization, tenantSettings } = schema

/** The tenant's settings, created with defaults the first time they are needed. */
export async function getTenantSettings(tx: Tx) {
  const [existing] = await tx.select().from(tenantSettings).limit(1)
  if (existing) return existing

  const [org] = await tx
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, sql`current_setting('app.tenant_id', true)`))
  if (!org) throw new DomainError('not_found', 'Tenant tidak ditemukan')

  await tx
    .insert(tenantSettings)
    .values({ documentCode: defaultDocumentCode(org.name) })
    .onConflictDoNothing()
  const [created] = await tx.select().from(tenantSettings).limit(1)
  if (!created) throw new Error('getTenantSettings: settings row missing after insert')
  return created
}

/**
 * Next running number for a document type. The row lock taken by the upsert
 * serializes concurrent requests, so two documents never share a number.
 */
export async function nextSequence(tx: Tx, docType: string) {
  const [row] = await tx
    .insert(documentCounters)
    .values({ docType, lastValue: 1 })
    .onConflictDoUpdate({
      target: [documentCounters.tenantId, documentCounters.docType],
      set: { lastValue: sql`${documentCounters.lastValue} + 1` },
    })
    .returning({ value: documentCounters.lastValue })
  if (!row) throw new Error('nextSequence: no row returned')
  return row.value
}
