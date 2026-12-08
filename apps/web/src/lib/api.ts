import type { AppType } from '@fabrikasi/api'
import { hc } from 'hono/client'

/** Typed client for the Hono API: request and response types come from the server routes. */
export const client = hc<AppType>(window.location.origin)

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Machine-readable code from the server, e.g. `not_a_member`. */
    readonly code?: string,
  ) {
    super(message)
  }
}

/** The user no longer has (or never picked) a tenant for this session. */
export const isTenantAccessError = (error: unknown) =>
  error instanceof ApiError && (error.code === 'not_a_member' || error.code === 'no_active_tenant')

/**
 * Throws on non-2xx, with the server's message when it sent one. The result is
 * narrowed to the success responses, so `.json()` is typed as the success body.
 */
export async function ok<T extends Response>(
  res: T | Promise<T>,
): Promise<Exclude<T, { ok: false }>> {
  const r = await res
  if (r.ok) return r as Exclude<T, { ok: false }>
  const body = (await r
    .clone()
    .json()
    .catch(() => null)) as { message?: string; error?: string } | null
  throw new ApiError(r.status, body?.message ?? `Permintaan gagal (${r.status})`, body?.error)
}
