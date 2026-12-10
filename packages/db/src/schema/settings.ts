import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { jobKind } from './costing'
import { files } from './files'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

/**
 * PPN handling. `ppn_dpp_nilai_lain`: 12% of DPP nilai lain (11/12 of the price),
 * the default for non-luxury goods and services since 2025. `ppn`: 12% of the full price.
 */
export const taxMode = pgEnum('tax_mode', ['none', 'ppn', 'ppn_dpp_nilai_lain'])

/** What the lines of a faktur pajak are: goods (BKP, "A") or services (JKP, "B"). */
export const coretaxItemKind = pgEnum('coretax_item_kind', ['goods', 'services'])

/** When a running number restarts at 1. `never` matches the IJT numbering. */
export const numberReset = pgEnum('number_reset', ['never', 'yearly', 'monthly'])

/**
 * The tenant's construction business qualification (SBU), which sets its PPh
 * final 4(2) rate: kecil, menengah/besar, or no certificate.
 */
export const constructionQualification = pgEnum('construction_qualification', [
  'small',
  'medium_large',
  'uncertified',
])

/** PDF template for quotes and invoices. */
export const documentTemplate = pgEnum('document_template', ['klasik', 'simple'])

/** Labels printed on the Simple template. */
export const documentLanguage = pgEnum('document_language', ['en', 'id'])

const blank = (name: string) => text(name).notNull().default('')

/**
 * One row per tenant, created with defaults on first use. The company name itself
 * lives on `organization.name`; everything else printed on documents is here.
 */
export const tenantSettings = pgTable(
  'tenant_settings',
  {
    tenantId: tenantId().primaryKey(),

    // Letterhead
    companyTagline: blank('company_tagline'),
    companyAddress: blank('company_address'),
    companyEmail: blank('company_email'),
    companyWebsite: blank('company_website'),
    companyContact: blank('company_contact'),

    // Payment, tax and signature block
    bankName: blank('bank_name'),
    bankAccountName: blank('bank_account_name'),
    bankAccountNumber: blank('bank_account_number'),
    bankBranch: blank('bank_branch'),
    npwp: blank('npwp'),
    pkpNumber: blank('pkp_number'),
    pkpDate: date('pkp_date'),
    signerName: blank('signer_name'),
    signerTitle: blank('signer_title'),
    /** City printed before the document date: "Bekasi, 8 Desember 2026". */
    documentCity: blank('document_city'),

    // Images on documents
    logoFileId: uuid('logo_file_id'),
    signatureFileId: uuid('signature_file_id'),
    stampFileId: uuid('stamp_file_id'),

    // Documents
    /** Short company code used in document numbers, e.g. "LPF". */
    documentCode: text('document_code').notNull(),
    quoteNumberFormat: text('quote_number_format')
      .notNull()
      .default('{####}/QUOTE/{KODE}/{ROMAN}/{YYYY}'),
    quoteNumberReset: numberReset('quote_number_reset').notNull().default('never'),
    quoteValidityDays: integer('quote_validity_days').notNull().default(14),
    quoteTerms: blank('quote_terms'),
    /** Printed above and below the quote's table; blank uses the template's wording. */
    quoteOpening: blank('quote_opening'),
    quoteClosing: blank('quote_closing'),
    projectNumberFormat: text('project_number_format').notNull().default('PRJ-{YYYY}-{###}'),
    projectNumberReset: numberReset('project_number_reset').notNull().default('yearly'),
    invoiceNumberFormat: text('invoice_number_format').notNull().default('INV/{YYYY}/{MM}/{####}'),
    invoiceNumberReset: numberReset('invoice_number_reset').notNull().default('never'),
    invoiceDueDays: integer('invoice_due_days').notNull().default(30),
    receiptNumberFormat: text('receipt_number_format').notNull().default('KW/{YYYY}/{####}'),
    receiptNumberReset: numberReset('receipt_number_reset').notNull().default('never'),
    deliveryNumberFormat: text('delivery_number_format').notNull().default('SJ/{YYYY}/{MM}/{####}'),
    deliveryNumberReset: numberReset('delivery_number_reset').notNull().default('monthly'),
    bastNumberFormat: text('bast_number_format').notNull().default('BAST/{YYYY}/{####}'),
    bastNumberReset: numberReset('bast_number_reset').notNull().default('yearly'),
    purchaseNumberFormat: text('purchase_number_format').notNull().default('PO/{YYYY}/{MM}/{####}'),
    purchaseNumberReset: numberReset('purchase_number_reset').notNull().default('monthly'),
    /** Default terms printed on a new PO; blank uses the template's wording. */
    purchaseTerms: blank('purchase_terms'),
    /** The PDF template for quotes and invoices; Klasik is the IJT app's layout. */
    documentTemplate: documentTemplate('document_template').notNull().default('klasik'),
    /** Accent colour of the Simple template: the rule under the letterhead and the title. */
    documentColor: text('document_color').notNull().default('#111827'),
    /** Labels of the Simple template. */
    documentLanguage: documentLanguage('document_language').notNull().default('en'),
    /** Null until the tenant fills it in; then PPh 4(2) withholding gets a suggested rate. */
    constructionQualification: constructionQualification('construction_qualification'),
    taxMode: taxMode('tax_mode').notNull().default('ppn_dpp_nilai_lain'),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('12.00'),
    /** The seller's NITKU (22 digits) on faktur pajak; blank means the head office (NPWP + 000000). */
    nitku: blank('nitku'),
    coretaxItemKind: coretaxItemKind('coretax_item_kind').notNull().default('goods'),
    /**
     * Account codes in the tenant's accounting software for the journal export:
     * receivable, revenue, PPN keluaran and so on. Missing keys use the defaults.
     */
    ledgerCodes: jsonb('ledger_codes').$type<Record<string, string>>().notNull().default({}),
    // Onboarding answers; null until the owner goes through the setup steps.
    /** The work the shop mostly does, for its starter template and sample quote. */
    mainJobKind: jobKind('main_job_kind'),
    /** Whether the tenant itself is a PKP and charges PPN. */
    pkp: boolean('pkp'),
    /** When the owner sent a quote to their own WhatsApp as a test. */
    onboardingWaTestAt: timestamp('onboarding_wa_test_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: 'tenant_settings_logo_fk',
      columns: [t.tenantId, t.logoFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    foreignKey({
      name: 'tenant_settings_signature_fk',
      columns: [t.tenantId, t.signatureFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    foreignKey({
      name: 'tenant_settings_stamp_fk',
      columns: [t.tenantId, t.stampFileId],
      foreignColumns: [files.tenantId, files.id],
    }),
    check('tenant_settings_document_color', sql`${t.documentColor} ~ '^#[0-9a-f]{6}$'`),
    tenantIsolation('tenant_settings'),
  ],
)

/**
 * Per-tenant running number per document type and period. `period` is '' when
 * the number never resets, 'YYYY' for a yearly reset and 'YYYY-MM' for monthly.
 */
export const documentCounters = pgTable(
  'document_counters',
  {
    tenantId: tenantId(),
    docType: text('doc_type').notNull(),
    period: text('period').notNull().default(''),
    lastValue: integer('last_value').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.docType, t.period] }),
    tenantIsolation('document_counters'),
  ],
)
