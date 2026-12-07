import { organizationClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'

export const authClient = createAuthClient({
  basePath: '/api/auth',
  plugins: [organizationClient()],
})

const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Email atau password salah.',
  USER_ALREADY_EXISTS: 'Email ini sudah terdaftar. Silakan masuk.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Email ini sudah terdaftar. Silakan masuk.',
  PASSWORD_TOO_SHORT: 'Password minimal 8 karakter.',
  ORGANIZATION_ALREADY_EXISTS: 'Nama usaha ini sudah dipakai. Coba nama lain.',
}

export function authErrorMessage(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return null
  return (error.code && messages[error.code]) || error.message || 'Terjadi kesalahan. Coba lagi.'
}

/** Only same-app paths, never `//host` or absolute URLs. */
export function safeRedirect(target: unknown) {
  return typeof target === 'string' && target.startsWith('/') && !target.startsWith('//')
    ? target
    : '/'
}
