// End-to-end tenant isolation through auth: two workshops, each sees only its own customers.
import { randomUUID } from 'node:crypto'
import { createDb, schema } from '@fabrikasi/db'
import { inArray } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app'
import { db } from '../src/db'
import { env } from '../src/env'

const origin = new URL(env.BETTER_AUTH_URL).origin
const run = randomUUID().slice(0, 8)
const created = { users: [] as string[], orgs: [] as string[] }

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers = new Headers({ origin })
  if (init.body !== undefined) headers.set('content-type', 'application/json')
  if (init.cookie) headers.set('cookie', init.cookie)
  return app.request(`${origin}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

async function signUpWithTenant(label: string) {
  const email = `${label}-${run}@example.test`
  const res = await call('/api/auth/sign-up/email', {
    method: 'POST',
    body: { name: `User ${label}`, email, password: 'rahasia-123' },
  })
  expect(res.status).toBe(200)
  const user = (await res.json()) as { user: { id: string } }
  created.users.push(user.user.id)
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')

  const org = await call('/api/auth/organization/create', {
    method: 'POST',
    cookie,
    body: { name: `CV ${label}`, slug: `cv-${label}-${run}` },
  })
  expect(org.status).toBe(200)
  created.orgs.push(((await org.json()) as { id: string }).id)
  return cookie
}

afterAll(async () => {
  const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
  await admin.delete(schema.organization).where(inArray(schema.organization.id, created.orgs))
  await admin.delete(schema.user).where(inArray(schema.user.id, created.users))
  await admin.$client.end()
  await db.$client.end()
})

describe('customers API', () => {
  it('rejects requests without a session', async () => {
    const res = await call('/api/customers')
    expect(res.status).toBe(401)
  })

  it('keeps each tenant’s customers separate', async () => {
    const a = await signUpWithTenant('a')
    const b = await signUpWithTenant('b')

    const post = await call('/api/customers', {
      method: 'POST',
      cookie: a,
      body: { name: 'PT Baja Makmur', phone: '0812-0000-1111', email: '' },
    })
    expect(post.status).toBe(201)
    const customer = (await post.json()) as { name: string; email: string | null }
    expect(customer).toMatchObject({ name: 'PT Baja Makmur', email: null })

    const listA = (await (await call('/api/customers', { cookie: a })).json()) as unknown[]
    const listB = (await (await call('/api/customers', { cookie: b })).json()) as unknown[]
    expect(listA).toHaveLength(1)
    expect(listB).toHaveLength(0)
  })

  it('validates input', async () => {
    const cookie = await signUpWithTenant('c')
    const res = await call('/api/customers', { method: 'POST', cookie, body: { name: ' ' } })
    expect(res.status).toBe(400)
  })
})
