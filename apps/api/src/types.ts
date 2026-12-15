import type { SubscriptionState } from '@fabrikasi/core/plans'
import type { Tx } from '@fabrikasi/db'
import type { Session } from './auth'

export type AppEnv = {
  Variables: {
    user: Session['user']
    session: Session['session']
    tenantId: string
    /** The user's roles in the active tenant, e.g. ['owner']. */
    roles: string[]
    /** Transaction scoped to the active tenant; every query in it is filtered by RLS. */
    tx: Tx
    /** Settles once `tx` has committed or rolled back: work that outlives the handler waits for it. */
    settled: Promise<void>
    /** The tenant's subscription today: plan, phase, read-only. */
    subscription: SubscriptionState
    /** A platform admin's support visit, when that is who is acting. */
    support: { endsAt: Date } | null
  }
}
