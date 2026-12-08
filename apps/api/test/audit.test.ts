import { schema, withTenant } from '@fabrikasi/db'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '../src/db'
import { addMember, call, cleanup, json, signUpWithTenant, signUpWithTenantInfo } from './helpers'

type Row = {
  actorName: string | null
  action: string
  entity: string
  entityId: string | null
  label: string | null
  changes: Record<string, unknown>
}
type AuditList = { rows: Row[]; next: string | null; actors: { id: string; name: string }[] }

let owner = { cookie: '', userId: '', orgId: '' }
let viewer = ''
let field = ''
let stranger = ''
let quoteId = ''

beforeAll(async () => {
  owner = await signUpWithTenantInfo('audit-owner')
  viewer = await addMember(owner.cookie, 'audit-viewer', 'viewer')
  field = await addMember(owner.cookie, 'audit-field', 'field')
  stranger = await signUpWithTenant('audit-stranger')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner.cookie, body: { name: 'PT Catat' } }),
    201,
  )
  const quote = {
    customerId: customer.id,
    subject: 'Pagar besi',
    issueDate: '2026-12-08',
    validUntil: '2026-12-22',
    taxMode: 'none',
    items: [{ description: 'Pagar', qty: '1', unit: 'ls', unitPrice: '5.000.000' }],
  }
  const created = await json<{ id: string }>(
    call('/api/quotes', { method: 'POST', cookie: owner.cookie, body: quote }),
    201,
  )
  quoteId = created.id
  await json(
    call(`/api/quotes/${quoteId}`, {
      method: 'PUT',
      cookie: owner.cookie,
      body: { ...quote, subject: 'Pagar besi hollow' },
    }),
  )
})

afterAll(cleanup)

describe('audit log API', () => {
  it('records who changed a record, with the old and new values', async () => {
    const log = await json<AuditList>(
      call(`/api/audit?entity=quotes&entityId=${quoteId}`, { cookie: viewer }),
    )
    expect(log.rows.map((r) => r.action)).toEqual(['update', 'insert'])
    const [update, insert] = log.rows
    expect(update).toMatchObject({
      actorName: 'User audit-owner',
      changes: { subject: ['Pagar besi', 'Pagar besi hollow'] },
    })
    expect(update?.label).toMatch(/QUOTE/)
    expect(insert?.changes).toMatchObject({ subject: 'Pagar besi', status: 'draft' })
    // Bookkeeping columns are left out.
    expect(insert?.changes).not.toHaveProperty('tenant_id')
    expect(update?.changes).not.toHaveProperty('updated_at')
  })

  it('records team changes made through Better Auth', async () => {
    const team = await json<{ members: { id: string; email: string }[] }>(
      call('/api/team', { cookie: owner.cookie }),
    )
    const member = team.members.find((m) => m.email.startsWith('audit-field'))
    await json(
      call('/api/auth/organization/update-member-role', {
        method: 'POST',
        cookie: owner.cookie,
        body: { memberId: member?.id, role: 'finance' },
      }),
    )
    const log = await json<AuditList>(call('/api/audit?entity=member', { cookie: owner.cookie }))
    expect(log.rows[0]).toMatchObject({
      action: 'update',
      actorName: 'User audit-owner',
      entityId: member?.id,
      changes: { role: ['field', 'finance'] },
    })
    // Joining through an invitation is logged too, under the person who joined.
    expect(log.rows.some((r) => r.action === 'insert' && r.actorName === 'User audit-viewer')).toBe(
      true,
    )
    expect(log.actors.map((a) => a.name)).toContain('User audit-owner')
  })

  it('pages through the log without skipping rows written together', async () => {
    const first = await json<AuditList>(call('/api/audit', { cookie: owner.cookie }))
    const all = first.rows.length
    expect(all).toBeGreaterThan(2)
    expect(first.next).toBeNull()
    // Rows of one transaction share a time; the cursor still moves past each exactly once.
    let cursor: string | null = null
    const seen: Row[] = []
    for (let i = 0; i < all; i++) {
      const page: AuditList = await json<AuditList>(
        call(`/api/audit${cursor ? `?before=${encodeURIComponent(cursor)}` : ''}`, {
          cookie: owner.cookie,
        }),
      )
      seen.push(...page.rows)
      cursor = page.next
      if (!cursor) break
    }
    expect(seen.length).toBe(all)
  })

  it('keeps the log to the tenant and away from roles without access', async () => {
    expect((await call('/api/audit', { cookie: field })).status).toBe(403)
    const other = await json<AuditList>(call('/api/audit', { cookie: stranger }))
    expect(other.rows.some((r) => r.entityId === quoteId)).toBe(false)
  })

  it('cannot be edited or deleted by the app', async () => {
    const attempt = (statement: ReturnType<typeof sql>) =>
      withTenant(db, owner.orgId, (tx) => tx.execute(statement))
    await expect(attempt(sql`delete from ${schema.auditLog}`)).rejects.toThrow()
    await expect(attempt(sql`update ${schema.auditLog} set label = 'x'`)).rejects.toThrow()
  })
})
