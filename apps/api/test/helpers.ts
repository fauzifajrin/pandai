import { randomUUID } from 'node:crypto'
import { createDb, schema } from '@fabrikasi/db'
import { inArray } from 'drizzle-orm'
import { expect } from 'vitest'
import { app } from '../src/app'
import { env } from '../src/env'

const origin = new URL(env.BETTER_AUTH_URL).origin
const run = randomUUID().slice(0, 8)
const created = { users: [] as string[], orgs: [] as string[] }

export async function call(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
) {
  const headers = new Headers({ ...init.headers, origin })
  if (init.body !== undefined) headers.set('content-type', 'application/json')
  if (init.cookie) headers.set('cookie', init.cookie)
  return app.request(`${origin}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

/** Uploads a file as multipart form data. */
export async function upload(
  cookie: string,
  file: { bytes: Uint8Array; name: string; type?: string },
  kind: string,
) {
  const form = new FormData()
  form.set('file', new File([file.bytes], file.name, { type: file.type ?? '' }))
  form.set('kind', kind)
  return app.request(`${origin}/api/files`, {
    method: 'POST',
    headers: new Headers({ origin, cookie }),
    body: form,
  })
}

/** Smallest valid PNG (1×1). */
export const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
)

/** Expects a PDF response; returns its bytes and the file name it is saved under. */
export async function pdf(res: Response | Promise<Response>) {
  const r = await res
  expect(r.status).toBe(200)
  expect(r.headers.get('content-type')).toBe('application/pdf')
  const bytes = new Uint8Array(await r.arrayBuffer())
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
  const name = decodeURIComponent(
    r.headers.get('content-disposition')?.match(/filename\*=UTF-8''(.+)$/)?.[1] ?? '',
  )
  return { bytes, name }
}

export async function json<T>(res: Response | Promise<Response>, status = 200) {
  const r = await res
  expect(r.status).toBe(status)
  return (await r.json()) as T
}

/** Signs up a user without a tenant. Returns the session cookie and user id. */
export async function signUp(label: string, email = `${label}-${run}@example.test`) {
  const res = await call('/api/auth/sign-up/email', {
    method: 'POST',
    body: { name: `User ${label}`, email, password: 'rahasia-123' },
  })
  const { user } = await json<{ user: { id: string } }>(res)
  created.users.push(user.id)
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  return { cookie, userId: user.id }
}

/** Signs up a user and creates a tenant they own and are active in. */
export async function signUpWithTenantInfo(label: string) {
  const { cookie, userId } = await signUp(label)
  const org = await json<{ id: string }>(
    call('/api/auth/organization/create', {
      method: 'POST',
      cookie,
      body: { name: `CV ${label} Teknik`, slug: `cv-${label}-${run}` },
    }),
  )
  created.orgs.push(org.id)
  return { cookie, userId, orgId: org.id }
}

/** Signs up a user and creates a tenant they are active in. Returns the session cookie. */
export async function signUpWithTenant(label: string) {
  return (await signUpWithTenantInfo(label)).cookie
}

/** Invites a new user to the owner's tenant with `role` and accepts. Returns their cookie. */
export async function addMember(ownerCookie: string, label: string, role: string) {
  const email = `${label}-${run}@example.test`
  const invitation = await json<{ id: string }>(
    call('/api/auth/organization/invite-member', {
      method: 'POST',
      cookie: ownerCookie,
      body: { email, role },
    }),
  )
  const { cookie } = await signUp(label, email)
  await json(
    call('/api/auth/organization/accept-invitation', {
      method: 'POST',
      cookie,
      body: { invitationId: invitation.id },
    }),
  )
  return cookie
}

export async function cleanup() {
  const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
  await admin.delete(schema.organization).where(inArray(schema.organization.id, created.orgs))
  await admin.delete(schema.user).where(inArray(schema.user.id, created.users))
  await admin.$client.end()
}
