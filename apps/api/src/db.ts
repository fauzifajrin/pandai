import { createDb } from '@fabrikasi/db'
import { env } from './env'

export const db = createDb(env.DATABASE_URL)
