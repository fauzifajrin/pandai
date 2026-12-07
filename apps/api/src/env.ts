import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  /** Runtime role, subject to RLS. */
  DATABASE_URL: z.string().min(1),
  /** Owner role. The worker needs it for the pg-boss schema. */
  DATABASE_URL_ADMIN: z.string().min(1).optional(),
  BETTER_AUTH_SECRET: z.string().min(32),
  /** Public origin the browser uses, e.g. https://app.example.com */
  BETTER_AUTH_URL: z.url(),
  /** Built web app served in production. */
  WEB_DIST: z.string().default('../web/dist'),
})

export const env = schema.parse(process.env)
