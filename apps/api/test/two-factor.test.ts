import { createHmac } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, signUp, signUpWithTenantInfo } from './helpers'

afterAll(cleanup)

const password = 'rahasia-123'
const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
const signIn = (email: string) =>
  call('/api/auth/sign-in/email', { method: 'POST', body: { email, password } })
const session = async (cookie: string) =>
  json<{ user: { email: string; twoFactorEnabled: boolean } } | null>(
    call('/api/auth/get-session', { cookie }),
  )

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), from the base32 secret in the otpauth URI. */
function totp(uri: string, at = Date.now()) {
  const secret = new URL(uri).searchParams.get('secret') ?? ''
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of secret.replace(/=+$/, ''))
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g)?.map((b) => Number.parseInt(b, 2)) ?? [])
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac('sha1', key).update(counter).digest()
  const offset = (mac[mac.length - 1] ?? 0) & 0xf
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

describe('two-factor sign-in', () => {
  it('turns on with the password and a code from the app, then asks for a code at sign-in', async () => {
    const email = `tfa-${crypto.randomUUID().slice(0, 8)}@example.test`
    let { cookie } = await signUp('tfa', email)

    const wrong = await json<{ code: string }>(
      call('/api/auth/two-factor/enable', {
        method: 'POST',
        cookie,
        body: { password: 'salah-sekali' },
      }),
      400,
    )
    expect(wrong.code).toBe('INVALID_PASSWORD')

    const setup = await json<{ totpURI: string; backupCodes: string[] }>(
      call('/api/auth/two-factor/enable', { method: 'POST', cookie, body: { password } }),
    )
    expect(setup.totpURI).toMatch(/^otpauth:\/\/totp\/Fabrikasi:.+\?/)
    expect(new URL(setup.totpURI).searchParams.get('issuer')).toBe('Fabrikasi')
    expect(setup.backupCodes).toHaveLength(10)

    // Not on until a code from the app is confirmed: sign-in still goes straight in.
    expect((await session(cookie))?.user.twoFactorEnabled).toBe(false)
    expect(await (await signIn(email)).json()).not.toHaveProperty('twoFactorRedirect')

    // Confirming swaps the session for one that knows 2FA is on, keeping the active tenant.
    const confirmed = await call('/api/auth/two-factor/verify-totp', {
      method: 'POST',
      cookie,
      body: { code: totp(setup.totpURI) },
    })
    expect(confirmed.status).toBe(200)
    expect(await session(cookie)).toBeNull()
    cookie = cookieOf(confirmed)
    expect((await session(cookie))?.user.twoFactorEnabled).toBe(true)

    // Password alone no longer signs in: no session until the second step.
    const first = await signIn(email)
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true })
    const pending = cookieOf(first)
    expect(await session(pending)).toBeNull()

    const bad = await json<{ code: string }>(
      call('/api/auth/two-factor/verify-totp', {
        method: 'POST',
        cookie: pending,
        body: { code: totp(setup.totpURI) === '000000' ? '111111' : '000000' },
      }),
      401,
    )
    expect(bad.code).toBe('INVALID_CODE')

    const ok = await call('/api/auth/two-factor/verify-totp', {
      method: 'POST',
      cookie: pending,
      body: { code: totp(setup.totpURI), trustDevice: false },
    })
    expect(ok.status).toBe(200)
    expect((await session(cookieOf(ok)))?.user.email).toBe(email)

    // A backup code works once.
    const code = setup.backupCodes[0] ?? ''
    const second = cookieOf(await signIn(email))
    const viaBackup = await call('/api/auth/two-factor/verify-backup-code', {
      method: 'POST',
      cookie: second,
      body: { code },
    })
    expect(viaBackup.status).toBe(200)
    expect((await session(cookieOf(viaBackup)))?.user.email).toBe(email)
    const third = cookieOf(await signIn(email))
    await json(
      call('/api/auth/two-factor/verify-backup-code', {
        method: 'POST',
        cookie: third,
        body: { code },
      }),
      401,
    )

    // Turning it off needs the password; then the password alone signs in again.
    await json(
      call('/api/auth/two-factor/disable', {
        method: 'POST',
        cookie,
        body: { password: 'salah-sekali' },
      }),
      400,
    )
    await json(call('/api/auth/two-factor/disable', { method: 'POST', cookie, body: { password } }))
    const plain = await signIn(email)
    expect(await plain.json()).not.toHaveProperty('twoFactorRedirect')
    expect((await session(cookieOf(plain)))?.user.email).toBe(email)
  })

  it('shows the owner which members have it on', async () => {
    const owner = await signUpWithTenantInfo('tfa-owner')
    const finance = await addMember(owner.cookie, 'tfa-finance', 'finance')
    const setup = await json<{ totpURI: string }>(
      call('/api/auth/two-factor/enable', {
        method: 'POST',
        cookie: finance,
        body: { password },
      }),
    )
    const confirmed = await call('/api/auth/two-factor/verify-totp', {
      method: 'POST',
      cookie: finance,
      body: { code: totp(setup.totpURI) },
    })
    expect(confirmed.status).toBe(200)
    // Still in the same tenant after the session swap.
    await json(call('/api/cash/accounts', { cookie: cookieOf(confirmed) }))
    const team = await json<{ members: { email: string; twoFactor: boolean }[] }>(
      call('/api/team', { cookie: owner.cookie }),
    )
    expect(team.members.map((m) => [m.email.split('-')[0], m.twoFactor])).toEqual([
      ['tfa', false],
      ['tfa', true],
    ])
  })
})
