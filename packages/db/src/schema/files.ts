import { index, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { tenantId, tenantIsolation } from './tenancy'

/** What an uploaded file is for; decides which types and sizes are accepted. */
export const fileKind = pgEnum('file_kind', [
  'logo',
  'signature',
  'stamp',
  'po',
  'receipt',
  'withholding_slip',
  /** Signed surat jalan or BAST, scanned or photographed. */
  'signed_document',
  'attachment',
  /** Photos and short videos for the company website. */
  'website',
])

/**
 * Uploaded files. The bytes live in object storage (or a local directory) under
 * `storage_key`; this row is the tenant-scoped record that every link points to.
 * Files are immutable: replacing one uploads a new file.
 */
export const files = pgTable(
  'files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    kind: fileKind('kind').notNull(),
    name: text('name').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    storageKey: text('storage_key').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('files_tenant_id_uq').on(t.tenantId, t.id),
    index('files_tenant_created_idx').on(t.tenantId, t.createdAt),
    tenantIsolation('files'),
  ],
)
