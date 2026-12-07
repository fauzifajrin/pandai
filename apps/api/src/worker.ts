// Background worker: PDF rendering, reminders, email and WhatsApp go here.
// Handlers that touch tenant data must use `withTenant(db, job.data.tenantId, ...)`.
import { PgBoss } from 'pg-boss'
import { db } from './db'
import { env } from './env'
import { type JobData, queues } from './jobs'

if (!env.DATABASE_URL_ADMIN) throw new Error('DATABASE_URL_ADMIN is required for the worker')

const boss = new PgBoss(env.DATABASE_URL_ADMIN)
boss.on('error', (err) => console.error('[worker]', err))

await boss.start()
await boss.createQueue(queues.ping)

await boss.work<JobData[typeof queues.ping]>(queues.ping, async ([job]) => {
  console.log('[worker] ping', job?.data.at)
})

await boss.send(queues.ping, { at: new Date().toISOString() })
console.log('[worker] started')

const shutdown = async () => {
  await boss.stop({ graceful: true })
  await db.$client.end()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
