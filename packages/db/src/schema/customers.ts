import { index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { tenantId, tenantIsolation, timestamps } from './tenancy'

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    npwp: text('npwp'),
    ...timestamps(),
  },
  (t) => [
    index('customers_tenant_id_idx').on(t.tenantId),
    // Target of same-tenant composite foreign keys.
    unique('customers_tenant_id_uq').on(t.tenantId, t.id),
    tenantIsolation('customers'),
  ],
)
