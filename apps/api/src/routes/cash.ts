import {
  cashAccountInput,
  cashCategoryInput,
  cashImportInput,
  cashListQuery,
  cashProjectOptions,
  cashTransactionInput,
  cashTransactionOwner,
  cashTransferInput,
  createCashAccount,
  createCashCategory,
  createCashTransaction,
  createCashTransfer,
  deleteCashAccount,
  deleteCashCategory,
  deleteCashTransaction,
  getCashTransaction,
  importCashTransactions,
  isOwnRecentProjectCost,
  listCashAccounts,
  listCashCategories,
  listCashImports,
  listCashTransactions,
  undoCashImport,
  updateCashAccount,
  updateCashCategory,
  updateCashTransaction,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))
const edit = requirePermission('cash.edit')
const view = requirePermission('cash.view')

const forbidden = (message = 'Peranmu tidak punya akses untuk ini') => ({
  error: 'forbidden' as const,
  message,
})

/** Field staff (cash.record without cash.edit) only record money spent on a project. */
const recordsOnly = (c: Context<AppEnv>) => !allowed(c, 'cash.edit') && allowed(c, 'cash.record')

const canRecordOrView = requirePermission('cash.view', 'cash.record')

/** Whether this member may change or delete the transaction. */
async function mayChange(c: Context<AppEnv>, id: string) {
  if (allowed(c, 'cash.edit')) return true
  if (!allowed(c, 'cash.record')) return false
  return isOwnRecentProjectCost(await cashTransactionOwner(c.var.tx, id), c.var.user.id)
}

const changeRefused = forbidden(
  'Biaya hanya bisa diubah oleh yang mencatat, paling lama 24 jam. Minta bagian keuangan untuk mengubahnya.',
)

export const cash = new Hono<AppEnv>()
  .use(requireTenant)
  // Accounts: balances for those who may see the books, names for field staff.
  .get('/accounts', canRecordOrView, async (c) =>
    c.json(await listCashAccounts(c.var.tx, { withBalance: allowed(c, 'cash.view') })),
  )
  .post('/accounts', edit, zValidator('json', cashAccountInput), async (c) =>
    c.json(await createCashAccount(c.var.tx, c.req.valid('json')), 201),
  )
  .put('/accounts/:id', edit, idParam, zValidator('json', cashAccountInput), async (c) =>
    c.json(await updateCashAccount(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/accounts/:id', edit, idParam, async (c) => {
    await deleteCashAccount(c.var.tx, c.req.valid('param').id)
    return c.json({ ok: true as const })
  })

  .get('/categories', canRecordOrView, async (c) => c.json(await listCashCategories(c.var.tx)))
  .post('/categories', edit, zValidator('json', cashCategoryInput), async (c) =>
    c.json(await createCashCategory(c.var.tx, c.req.valid('json')), 201),
  )
  .put('/categories/:id', edit, idParam, zValidator('json', cashCategoryInput), async (c) =>
    c.json(await updateCashCategory(c.var.tx, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/categories/:id', edit, idParam, async (c) => {
    await deleteCashCategory(c.var.tx, c.req.valid('param').id)
    return c.json({ ok: true as const })
  })

  .get('/projects', canRecordOrView, async (c) => c.json(await cashProjectOptions(c.var.tx)))

  .get('/transactions', canRecordOrView, zValidator('query', cashListQuery), async (c) =>
    c.json(
      await listCashTransactions(c.var.tx, c.req.valid('query'), {
        // Without the books, a member sees only what they recorded.
        createdBy: allowed(c, 'cash.view') ? undefined : c.var.user.id,
      }),
    ),
  )
  .get('/transactions/:id', canRecordOrView, idParam, async (c) => {
    const id = c.req.valid('param').id
    if (!allowed(c, 'cash.view')) {
      const owner = await cashTransactionOwner(c.var.tx, id)
      if (owner.createdBy !== c.var.user.id) return c.json(forbidden(), 403)
    }
    return c.json(await getCashTransaction(c.var.tx, id))
  })
  .post(
    '/transactions',
    requirePermission('cash.edit', 'cash.record'),
    zValidator('json', cashTransactionInput),
    async (c) => {
      const data = c.req.valid('json')
      if (recordsOnly(c) && (data.direction !== 'out' || !data.projectId)) {
        return c.json(forbidden('Peranmu hanya bisa mencatat biaya proyek'), 403)
      }
      return c.json(await createCashTransaction(c.var.tx, data, { userId: c.var.user.id }), 201)
    },
  )
  .put(
    '/transactions/:id',
    requirePermission('cash.edit', 'cash.record'),
    idParam,
    zValidator('json', cashTransactionInput),
    async (c) => {
      const id = c.req.valid('param').id
      const data = c.req.valid('json')
      if (!(await mayChange(c, id))) return c.json(changeRefused, 403)
      if (recordsOnly(c) && (data.direction !== 'out' || !data.projectId)) {
        return c.json(forbidden('Peranmu hanya bisa mencatat biaya proyek'), 403)
      }
      return c.json(await updateCashTransaction(c.var.tx, id, data))
    },
  )
  .delete(
    '/transactions/:id',
    requirePermission('cash.edit', 'cash.record'),
    idParam,
    async (c) => {
      const id = c.req.valid('param').id
      if (!(await mayChange(c, id))) return c.json(changeRefused, 403)
      await deleteCashTransaction(c.var.tx, id)
      return c.json({ ok: true as const })
    },
  )

  .post('/transfers', edit, zValidator('json', cashTransferInput), async (c) =>
    c.json(await createCashTransfer(c.var.tx, c.req.valid('json'), { userId: c.var.user.id }), 201),
  )

  .get('/imports', view, async (c) => c.json(await listCashImports(c.var.tx)))
  .post(
    '/imports',
    edit,
    bodyLimit({
      maxSize: 4 * 1024 * 1024,
      onError: (c) => c.json({ error: 'too_large', message: 'Data impor terlalu besar' }, 413),
    }),
    zValidator('json', cashImportInput),
    async (c) =>
      c.json(
        await importCashTransactions(c.var.tx, c.req.valid('json'), { userId: c.var.user.id }),
        201,
      ),
  )
  .delete('/imports/:id', edit, idParam, async (c) =>
    c.json(await undoCashImport(c.var.tx, c.req.valid('param').id)),
  )
