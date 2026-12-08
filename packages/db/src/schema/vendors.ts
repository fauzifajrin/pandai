import { boolean, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

/** Suppliers and subcontractors the tenant buys from; picked on cash expenses. */
export const vendors = pgTable(
  'vendors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    /** What they supply, e.g. "Besi & plat", "Galvanis", "Sewa crane". */
    supplies: text('supplies'),
    contactName: text('contact_name'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    npwp: text('npwp'),
    bankName: text('bank_name'),
    bankAccount: text('bank_account'),
    bankHolder: text('bank_holder'),
    notes: text('notes'),
    /** Hidden from pickers; its history stays. */
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    index('vendors_tenant_name_idx').on(t.tenantId, t.name),
    unique('vendors_tenant_id_uq').on(t.tenantId, t.id),
    tenantIsolation('vendors'),
  ],
)
