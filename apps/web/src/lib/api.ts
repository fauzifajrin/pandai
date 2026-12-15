import type { AppType } from '@fabrikasi/api'
import { hc } from 'hono/client'

/**
 * The tenant this tab shows. The active tenant lives in the session, shared by
 * every tab, so each request names the one on screen: the API refuses it with
 * `tenant_changed` once another tab has switched, and this tab reloads.
 */
let shownTenant: string | null = null
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('tenant')

export function showTenant(id: string | null) {
  shownTenant = id
}

/** After this tab switches or creates a business: other tabs reload into it. */
export function announceTenant(id: string) {
  shownTenant = id
  tabs?.postMessage(id)
}

tabs?.addEventListener('message', (event: MessageEvent<string>) => {
  if (shownTenant && event.data !== shownTenant) reloadIntoActiveTenant()
})

/** Drops everything on screen from the previous tenant. */
export function reloadIntoActiveTenant() {
  shownTenant = null
  window.location.assign('/dashboard')
}

/** Typed client for the Hono API: request and response types come from the server routes. */
export const client = hc<AppType>(window.location.origin, {
  headers: (): Record<string, string> => (shownTenant ? { 'x-tenant': shownTenant } : {}),
})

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

/** Another tab switched the session to a different tenant. */
export const isTenantChanged = (error: unknown) =>
  error instanceof ApiError && error.code === 'tenant_changed'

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
