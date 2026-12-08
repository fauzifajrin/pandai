// Applies pending migrations. Unlike `drizzle-kit migrate`, it prints the SQL error when one fails.
import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDb } from './client'

try {
  process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)))
} catch {
  // CI and production pass env vars directly.
}

const url = process.env.DATABASE_URL_ADMIN
if (!url) throw new Error('DATABASE_URL_ADMIN is not set')

const db = createDb(url)
try {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) })
  console.log('Migrations applied')
} catch (err) {
  console.error('Migration failed:', err)
  process.exitCode = 1
} finally {
  await db.$client.end()
}
