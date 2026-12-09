import { boolean, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

/**
 * The tenant's company-profile website (the Website add-on), one row per tenant.
 * Its words and picked photos live in `content` as one document, checked by the
 * zod schema in core; company details, projects and photos come from the app.
 */
export const websites = pgTable(
  'websites',
  {
    tenantId: tenantId().primaryKey(),
    /** Its address: `/w/{slug}`. Unique across tenants, so a slug points at one site. */
    slug: text('slug').notNull(),
    /** Shown to visitors. Unpublished, only signed-in members can open it. */
    published: boolean('published').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    content: jsonb('content').$type<Record<string, unknown>>().notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('websites_slug_uq').on(t.slug), tenantIsolation('websites')],
)
