import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUpWithTenantInfo } from './helpers'

let owner = { cookie: '', userId: '', orgId: '' }

beforeAll(async () => {
  owner = await signUpWithTenantInfo('guard-owner')
})

afterAll(cleanup)

describe('a tab still showing another tenant', () => {
  it('passes requests naming the active tenant, or none', async () => {
    const named = await call('/api/customers', {
      cookie: owner.cookie,
      headers: { 'x-tenant': owner.orgId },
    })
    expect(named.status).toBe(200)
    const unnamed = await call('/api/me', { cookie: owner.cookie, headers: { 'x-tenant': '' } })
    expect(unnamed.status).toBe(200)
  })

  it('refuses reads and writes naming a tenant the session no longer has active', async () => {
    const read = await json<{ error: string }>(
      call('/api/customers', { cookie: owner.cookie, headers: { 'x-tenant': 'another-tenant' } }),
      409,
    )
    expect(read.error).toBe('tenant_changed')

    await json(
      call('/api/customers', {
        method: 'POST',
        cookie: owner.cookie,
        headers: { 'x-tenant': 'another-tenant' },
        body: { name: 'PT Salah Usaha' },
      }),
      409,
    )
    const customers = await json<{ name: string }[]>(
      call('/api/customers', { cookie: owner.cookie }),
    )
    expect(customers.some((c) => c.name === 'PT Salah Usaha')).toBe(false)
  })
})
