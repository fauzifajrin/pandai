import { defineConfig } from 'drizzle-kit'

try {
  process.loadEnvFile('../../.env')
} catch {
  // CI and production pass env vars directly.
}

const url = process.env.DATABASE_URL_ADMIN
if (!url) throw new Error('DATABASE_URL_ADMIN is not set')

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url },
  strict: true,
  verbose: true,
})
