import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { app } from './app'
import { db } from './db'
import { env } from './env'

if (env.NODE_ENV === 'production') {
  // One container: the API also serves the built SPA, with index.html as fallback.
  app.use('/*', serveStatic({ root: env.WEB_DIST }))
  app.get('*', serveStatic({ root: env.WEB_DIST, path: 'index.html' }))
}

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`)
})

const shutdown = () => {
  server.close(() => {
    void db.$client.end().finally(() => process.exit(0))
  })
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
