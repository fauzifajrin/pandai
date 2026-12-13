import { trialAvailable } from '@fabrikasi/core'
import { Hono } from 'hono'
import { auth } from '../auth'
import { db } from '../db'

/** About the signed-in account itself, before or outside any business. */
export const account = new Hono().get('/trial', async (c) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!result) return c.json({ error: 'unauthorized' as const }, 401)
  // Whether the next business this account creates gets the free trial.
  return c.json({ trialAvailable: await trialAvailable(db, result.user.id) })
})
