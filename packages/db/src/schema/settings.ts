import { integer, numeric, pgEnum, pgTable, primaryKey, text } from 'drizzle-orm/pg-core'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

/**
 * PPN handling. `ppn_dpp_nilai_lain`: 12% of DPP nilai lain (11/12 of the price),
 * the default for non-luxury goods and services since 2025. `ppn`: 12% of the full price.
 */
export const taxMode = pgEnum('tax_mode', ['none', 'ppn', 'ppn_dpp_nilai_lain'])

/** One row per tenant, created with defaults on first use. */
export const tenantSettings = pgTable(
  'tenant_settings',
  {
    tenantId: tenantId().primaryKey(),
    /** Short company code used in document numbers, e.g. "LPF". */
    documentCode: text('document_code').notNull(),
    quoteNumberFormat: text('quote_number_format')
      .notNull()
      .default('{####}/QUOTE/{KODE}/{ROMAN}/{YYYY}'),
    quoteValidityDays: integer('quote_validity_days').notNull().default(14),
    quoteTerms: text('quote_terms').notNull().default(''),
    taxMode: taxMode('tax_mode').notNull().default('ppn_dpp_nilai_lain'),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('12.00'),
    ...timestamps(),
  },
  () => [tenantIsolation('tenant_settings')],
)

/** Per-tenant running number per document type. Never resets, like the IJT numbering. */
export const documentCounters = pgTable(
  'document_counters',
  {
    tenantId: tenantId(),
    docType: text('doc_type').notNull(),
    lastValue: integer('last_value').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.docType] }), tenantIsolation('document_counters')],
)
