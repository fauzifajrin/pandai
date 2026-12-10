import { boolean, index, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

/** What `customers.npwp` holds, for the buyer on a faktur pajak. */
export const customerTaxIdKind = pgEnum('customer_tax_id_kind', [
  'npwp',
  'nik',
  'passport',
  'other',
])

/** Buyers that collect the PPN themselves: a government treasurer (kode 02) or a BUMN and other appointed collectors (kode 03). */
export const vatCollector = pgEnum('vat_collector', ['treasurer', 'other'])

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    /** Person to address documents to (Attn), filled into new quotes. */
    contactName: text('contact_name'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    /** NPWP (or the NIK used as NPWP); a NIK, passport or other ID per `taxIdKind`. */
    npwp: text('npwp'),
    /** A PKP customer needs a faktur pajak with its NPWP for every invoice. */
    pkp: boolean('pkp').notNull().default(false),
    taxIdKind: customerTaxIdKind('tax_id_kind').notNull().default('npwp'),
    /** The buyer's branch (NITKU, 22 digits); blank means its head office. */
    nitku: text('nitku'),
    vatCollector: vatCollector('vat_collector'),
    ...timestamps(),
  },
  (t) => [
    index('customers_tenant_id_idx').on(t.tenantId),
    // Target of same-tenant composite foreign keys.
    unique('customers_tenant_id_uq').on(t.tenantId, t.id),
    tenantIsolation('customers'),
  ],
)
