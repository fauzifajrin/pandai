import { afterAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUp } from './helpers'

afterAll(cleanup)

const signIn = (email: string, password: string) =>
  call('/api/auth/sign-in/email', { method: 'POST', body: { email, password } })

describe('changing the password', () => {
  it('needs the current password, then signs out other devices', async () => {
    const email = `account-${crypto.randomUUID().slice(0, 8)}@example.test`
    const first = await signUp('account', email)
    const other = await signIn(email, 'rahasia-123')
    expect(other.status).toBe(200)
    const otherCookie = other.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')

    const wrong = await json<{ code: string }>(
      call('/api/auth/change-password', {
        method: 'POST',
        cookie: first.cookie,
        body: { currentPassword: 'salah-sekali', newPassword: 'rahasia-baru-456' },
      }),
      400,
    )
    expect(wrong.code).toBe('INVALID_PASSWORD')

    await json(
      call('/api/auth/change-password', {
        method: 'POST',
        cookie: first.cookie,
        body: {
          currentPassword: 'rahasia-123',
          newPassword: 'rahasia-baru-456',
          revokeOtherSessions: true,
        },
      }),
    )

    expect((await signIn(email, 'rahasia-123')).status).toBe(401)
    expect((await signIn(email, 'rahasia-baru-456')).status).toBe(200)
    const session = await json<unknown>(call('/api/auth/get-session', { cookie: otherCookie }))
    expect(session).toBeNull()
  })
})
