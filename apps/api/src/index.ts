import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Context } from 'hono'
import { app } from './app'
import { db } from './db'
import { env } from './env'

if (env.NODE_ENV === 'production') {
  // One container: the API also serves the built SPA, with index.html as fallback.
  // Hashed build files never change. Everything else (index.html, sw.js, the manifest) is
  // re-checked every time, or Cloudflare and browsers keep serving the previous release
  // after a deploy and installed apps miss new screens.
  const cache = (path: string) =>
    /\/assets\/[^/]+-[\w-]{8,}\.\w+$/.test(path)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache'
  const onFound = (path: string, c: Context) => {
    c.header('cache-control', cache(path))
  }
  app.use('/*', serveStatic({ root: env.WEB_DIST, onFound }))
  // A page opened before a deploy asks for the previous release's files.
  if (env.ASSET_ARCHIVE) app.use('/assets/*', serveStatic({ root: env.ASSET_ARCHIVE, onFound }))
  // A build file that is gone is a 404, not the app's page: the browser can't run HTML
  // as a script, and the app reloads itself when a screen fails to load.
  app.get('/assets/*', (c) => {
    c.header('cache-control', 'no-store')
    return c.text('Not found', 404)
  })
  app.get('*', serveStatic({ root: env.WEB_DIST, path: 'index.html', onFound }))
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
