import { DomainError, type DomainErrorCode } from '@fabrikasi/core'
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'
import { logger } from 'hono/logger'
import { secureHeaders } from 'hono/secure-headers'
import { auth } from './auth'
import { env, googleEnabled } from './env'
import { authRequest } from './request-context'
import { account } from './routes/account'
import { accounting } from './routes/accounting'
import { assets } from './routes/assets'
import { assistant } from './routes/assistant'
import { audit } from './routes/audit'
import { billing, paymentWebhooks } from './routes/billing'
import { cash } from './routes/cash'
import { customers } from './routes/customers'
import { dashboard } from './routes/dashboard'
import { estimates, estimateTemplates, materials, serviceRates } from './routes/estimates'
import { field } from './routes/field'
import { files } from './routes/files'
import { basts, deliveries } from './routes/handovers'
import { invoices } from './routes/invoices'
import { leads } from './routes/leads'
import { me } from './routes/me'
import { notifications } from './routes/notifications'
import { onboarding } from './routes/onboarding'
import { platform } from './routes/platform'
import { projects } from './routes/projects'
import { publicQuotes } from './routes/public'
import { purchases } from './routes/purchases'
import { quotes } from './routes/quotes'
import { reports } from './routes/reports'
import { settings } from './routes/settings'
import { stock } from './routes/stock'
import { taxInvoices } from './routes/tax-invoices'
import { invitations, team } from './routes/team'
import { vendors } from './routes/vendors'
import { website } from './routes/website'
import { homePage, sites } from './website/routes'

export const app = new Hono()

if (env.NODE_ENV !== 'test') app.use(logger())
app.use(secureHeaders())
app.use('/api/*', csrf())

app.on(['GET', 'POST'], '/api/auth/*', (c) =>
  authRequest.run(c.req.raw.headers, () => auth.handler(c.req.raw)),
)

const routes = app
  .get('/api/health', (c) => c.json({ ok: true }))
  // Which sign-in methods the login page offers.
  .get('/api/auth-options', (c) => c.json({ google: googleEnabled }))
  .route('/api/me', me)
  .route('/api/account', account)
  .route('/api/dashboard', dashboard)
  .route('/api/reports', reports)
  .route('/api/customers', customers)
  .route('/api/vendors', vendors)
  .route('/api/files', files)
  .route('/api/field', field)
  .route('/api/leads', leads)
  .route('/api/quotes', quotes)
  .route('/api/projects', projects)
  .route('/api/purchases', purchases)
  .route('/api/stock', stock)
  .route('/api/assets', assets)
  .route('/api/cash', cash)
  .route('/api/invoices', invoices)
  .route('/api/tax-invoices', taxInvoices)
  .route('/api/accounting', accounting)
  .route('/api/deliveries', deliveries)
  .route('/api/basts', basts)
  .route('/api/materials', materials)
  .route('/api/service-rates', serviceRates)
  .route('/api/estimates', estimates)
  .route('/api/estimate-templates', estimateTemplates)
  .route('/api/settings', settings)
  .route('/api/website', website)
  .route('/api/team', team)
  .route('/api/invitations', invitations)
  .route('/api/notifications', notifications)
  .route('/api/onboarding', onboarding)
  .route('/api/assistant', assistant)
  .route('/api/audit', audit)
  .route('/api/billing', billing)
  .route('/api/webhooks', paymentWebhooks)
  .route('/api/platform', platform)
  .route('/api/public/quotes', publicQuotes)

app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404))

// Public company websites, outside the typed API.
app.route('/w', sites)
app.get('/', homePage)

const domainStatus = {
  not_found: 404,
  invalid_state: 409,
  invalid_input: 422,
  forbidden: 403,
  plan_limit: 402,
  rate_limited: 429,
} as const satisfies Record<DomainErrorCode, number>

app.onError((err, c) => {
  if (err instanceof DomainError) {
    return c.json({ error: err.code, message: err.message }, domainStatus[err.code])
  }
  if (err instanceof HTTPException) return err.getResponse()
  console.error(err)
  return c.json({ error: 'internal_error' }, 500)
})

/** Imported by the web app for the typed RPC client. */
export type AppType = typeof routes
