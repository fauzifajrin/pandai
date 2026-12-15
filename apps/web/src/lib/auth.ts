import { ac, authRoles } from '@fabrikasi/core/auth-access'
import { redirect } from '@tanstack/react-router'
import { organizationClient, twoFactorClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { ApiError } from './api'

export const authClient = createAuthClient({
  basePath: '/api/auth',
  // The login page handles the second step itself (no redirect to a separate page).
  plugins: [organizationClient({ ac, roles: authRoles }), twoFactorClient()],
})

const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Email atau password salah.',
  USER_ALREADY_EXISTS: 'Email ini sudah terdaftar. Silakan masuk.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Email ini sudah terdaftar. Silakan masuk.',
  PASSWORD_TOO_SHORT: 'Password minimal 8 karakter.',
  INVALID_PASSWORD: 'Password sekarang salah.',
  CREDENTIAL_ACCOUNT_NOT_FOUND: 'Akun ini masuk dengan Google, jadi tidak punya password.',
  ORGANIZATION_ALREADY_EXISTS: 'Nama usaha ini sudah dipakai. Coba nama lain.',
  INVALID_EMAIL: 'Format email tidak valid.',
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: 'Email ini sudah jadi anggota.',
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION:
    'Hanya owner atau admin yang bisa mengundang.',
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: 'Kamu tidak bisa mengundang dengan peran ini.',
  INVITATION_NOT_FOUND: 'Undangan tidak ditemukan atau sudah tidak berlaku.',
  YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION: 'Undangan ini untuk email lain.',
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER: 'Kamu tidak bisa mengubah peran anggota ini.',
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER: 'Kamu tidak bisa mengeluarkan anggota ini.',
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: 'Usaha harus punya minimal satu pemilik.',
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER: 'Usaha harus punya minimal satu pemilik.',
  YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION: 'Kamu tidak bisa membatalkan undangan ini.',
  INVALID_CODE: 'Kode salah. Pakai kode terbaru dari aplikasi; pastikan jam di HP sudah benar.',
  INVALID_BACKUP_CODE: 'Kode cadangan salah atau sudah pernah dipakai.',
  INVALID_TWO_FACTOR_COOKIE: 'Waktu verifikasi habis. Masuk lagi dengan password.',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Terlalu banyak percobaan. Masuk lagi dengan password.',
  ACCOUNT_TEMPORARILY_LOCKED:
    'Terlalu banyak kode salah, akun dikunci sementara. Coba lagi 15 menit lagi.',
  TOTP_ALREADY_ENABLED: 'Verifikasi dua langkah sudah aktif.',
  TWO_FACTOR_NOT_ENABLED: 'Verifikasi dua langkah belum aktif.',
  SESSION_NOT_FRESH: 'Demi keamanan, keluar lalu masuk lagi sebelum mengubah ini.',
}

export function authErrorMessage(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return null
  return (error.code && messages[error.code]) || error.message || 'Terjadi kesalahan. Coba lagi.'
}

/** Only same-app paths, never `//host` or absolute URLs. */
export function safeRedirect(target: unknown) {
  return typeof target === 'string' && target.startsWith('/') && !target.startsWith('//')
    ? target
    : '/dashboard'
}

/** Unwraps a Better Auth client call: returns its data or throws with a readable message. */
export async function authCall<T>(
  request: Promise<{ data: T | null; error: { code?: string; message?: string } | null }>,
) {
  const { data, error } = await request
  if (error) throw new Error(authErrorMessage(error) ?? undefined)
  return data as T
}

/**
 * The signed-in session for a guarded page, or a redirect to log in when there is none.
 * A busy server (429), a failed request or no network is not "logged out": that throws
 * an error the page shows with a retry, so the member stays on the page they asked for.
 */
export async function requireSession(href: string) {
  let result: Awaited<ReturnType<typeof authClient.getSession>>
  try {
    result = await authClient.getSession()
  } catch {
    throw new ApiError(0, 'Tidak bisa menghubungi server. Cek koneksi lalu coba lagi.', 'offline')
  }
  const { data, error } = result
  if (data) return data
  if (error && error.status !== 401) {
    throw error.status === 429
      ? new ApiError(429, 'Server sedang sibuk. Tunggu sebentar lalu coba lagi.', 'rate_limited')
      : new ApiError(
          error.status ?? 0,
          'Sesi belum bisa diperiksa. Coba lagi sebentar lagi.',
          'session_unavailable',
        )
  }
  throw redirect({ to: '/login', search: { redirect: href } })
}
