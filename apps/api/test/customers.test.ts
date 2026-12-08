// End-to-end tenant isolation through auth: two workshops, each sees only its own customers.
import { afterAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUpWithTenant } from './helpers'

afterAll(cleanup)

describe('customers API', () => {
  it('rejects requests without a session', async () => {
    const res = await call('/api/customers')
    expect(res.status).toBe(401)
  })

  it('keeps each tenant’s customers separate', async () => {
    const a = await signUpWithTenant('a')
    const b = await signUpWithTenant('b')

    const customer = await json<{ name: string; email: string | null }>(
      call('/api/customers', {
        method: 'POST',
        cookie: a,
        body: { name: 'PT Baja Makmur', phone: '0812-0000-1111', email: '' },
      }),
      201,
    )
    expect(customer).toMatchObject({ name: 'PT Baja Makmur', email: null })

    expect(await json<unknown[]>(call('/api/customers', { cookie: a }))).toHaveLength(1)
    expect(await json<unknown[]>(call('/api/customers', { cookie: b }))).toHaveLength(0)
  })

  it('validates input', async () => {
    const cookie = await signUpWithTenant('c')
    const res = await call('/api/customers', { method: 'POST', cookie, body: { name: ' ' } })
    expect(res.status).toBe(400)
  })
})
