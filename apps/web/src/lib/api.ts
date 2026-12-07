import type { AppType } from '@fabrikasi/api'
import { hc } from 'hono/client'

/** Typed client for the Hono API: request and response types come from the server routes. */
export const client = hc<AppType>(window.location.origin)

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Throws on non-2xx so TanStack Query treats it as an error. */
export async function ok<T extends Response>(res: T | Promise<T>) {
  const r = await res
  if (!r.ok) throw new ApiError(r.status, `${r.status} ${r.statusText}`)
  return r
}
