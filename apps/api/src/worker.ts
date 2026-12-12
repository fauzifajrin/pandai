// Background worker: PDF rendering, reminders, email and WhatsApp go here.
// Handlers that touch tenant data must use `withTenant(db, job.data.tenantId, ...)`.
import { purgeAllOldConversations } from '@fabrikasi/core'
import { ASSISTANT_RETENTION_DAYS } from '@fabrikasi/core/assistant'
import { PgBoss } from 'pg-boss'
import { runBillingCycle } from './billing-job'
import { db } from './db'
import { env } from './env'
import { type JobData, queues } from './jobs'
import { runAssetReminders, runInvoiceReminders, runTaxInvoiceReminders } from './reminders'

if (!env.DATABASE_URL_ADMIN) throw new Error('DATABASE_URL_ADMIN is required for the worker')

const boss = new PgBoss(env.DATABASE_URL_ADMIN)
boss.on('error', (err) => console.error('[worker]', err))

await boss.start()
await boss.createQueue(queues.ping)

await boss.work<JobData[typeof queues.ping]>(queues.ping, async ([job]) => {
  console.log('[worker] ping', job?.data.at)
})

await boss.send(queues.ping, { at: new Date().toISOString() })

// Due-date reminders every morning, Jakarta time.
await boss.createQueue(queues.invoiceReminders)
await boss.schedule(queues.invoiceReminders, '0 8 * * *', {}, { tz: 'Asia/Jakarta' })
await boss.work(queues.invoiceReminders, async () => {
  const created = await runInvoiceReminders()
  console.log(`[worker] invoice reminders: ${created}`)
  const tax = await runTaxInvoiceReminders()
  console.log(`[worker] faktur pajak reminders: ${tax}`)
  const assets = await runAssetReminders()
  console.log(`[worker] asset service reminders: ${assets}`)
})

// Subscription invoices and reminders, before the working day starts.
await boss.createQueue(queues.billing)
await boss.schedule(queues.billing, '0 7 * * *', {}, { tz: 'Asia/Jakarta' })
await boss.work(queues.billing, async () => {
  const sent = await runBillingCycle()
  console.log(`[worker] billing reminders: ${sent}`)
})
// AI chats idle for longer than the retention period, at night.
await boss.createQueue(queues.assistantCleanup)
await boss.schedule(queues.assistantCleanup, '30 2 * * *', {}, { tz: 'Asia/Jakarta' })
await boss.work(queues.assistantCleanup, async () => {
  const deleted = await purgeAllOldConversations(db, ASSISTANT_RETENTION_DAYS)
  console.log(`[worker] old AI chats deleted: ${deleted}`)
})
console.log('[worker] started')

const shutdown = async () => {
  await boss.stop({ graceful: true })
  await db.$client.end()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
