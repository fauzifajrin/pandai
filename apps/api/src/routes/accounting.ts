import {
  accountingJournal,
  accountingQuery,
  getLedgerSetup,
  ledgerSetupInput,
  updateLedgerSetup,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

// The accountant (viewer) and finance export; finance keeps the account codes.
const view = requirePermission('reports.view')

export const accounting = new Hono<AppEnv>()
  .use(requireTenant)
  .get('/journal', view, zValidator('query', accountingQuery), async (c) =>
    c.json(await accountingJournal(c.var.tx, c.req.valid('query'))),
  )
  .get('/accounts', view, async (c) => c.json(await getLedgerSetup(c.var.tx)))
  .put(
    '/accounts',
    requirePermission('cash.edit'),
    zValidator('json', ledgerSetupInput),
    async (c) => {
      await updateLedgerSetup(c.var.tx, c.req.valid('json'))
      return c.json(await getLedgerSetup(c.var.tx))
    },
  )
