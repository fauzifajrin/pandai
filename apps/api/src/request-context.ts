import { AsyncLocalStorage } from 'node:async_hooks'

/** Headers of the auth request being handled, so Better Auth hooks can tell who acted. */
export const authRequest = new AsyncLocalStorage<Headers>()
