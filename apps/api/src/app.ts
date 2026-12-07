import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { logger } from 'hono/logger'
import { secureHeaders } from 'hono/secure-headers'
import { auth } from './auth'
import { env } from './env'
import { customers } from './routes/customers'

export const app = new Hono()

if (env.NODE_ENV !== 'test') app.use(logger())
app.use(secureHeaders())
app.use('/api/*', csrf())

app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw))

const routes = app
  .get('/api/health', (c) => c.json({ ok: true }))
  .route('/api/customers', customers)

app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404))

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: 'internal_error' }, 500)
})

/** Imported by the web app for the typed RPC client. */
export type AppType = typeof routes
