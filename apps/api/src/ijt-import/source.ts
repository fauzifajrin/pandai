// Reads the old IJT app's database (Prisma schema in the IJT repo) into plain
// objects. Read-only: one REPEATABLE READ READ ONLY transaction, so every table
// comes from the same moment even while the old app keeps running.
import { createDb } from '@fabrikasi/db'

/** Amounts and quantities are Postgres numeric as text; dates are YYYY-MM-DD. */
export interface IjtCompany {
  name: string
  address: string
  city: string
  phone: string
  email: string
  website: string | null
  npwp: string
  bankAccounts: unknown
  numberingFormats: unknown
  signatureName: string
  signatureRole: string
  /** `data:image/jpeg;base64,…` */
  signatureImage: string | null
}

export interface IjtCustomer {
  id: string
  name: string
  picName: string | null
  email: string | null
  phone: string | null
  address: string | null
  city: string | null
  npwp: string | null
  isPkp: boolean
  notes: string | null
  createdAt: Date
  deleted: boolean
}

export interface IjtVendor {
  id: string
  name: string
  picName: string | null
  email: string | null
  phone: string | null
  address: string | null
  city: string | null
  notes: string | null
  createdAt: Date
  deleted: boolean
}

export interface IjtLine {
  description: string
  quantity: string
  unit: string
  unitPrice: string
  discount: string
  subtotal: string
}

interface IjtDocument {
  id: string
  number: string
  date: string
  customerId: string
  customerSnapshot: { name?: string; picName?: string | null } | null
  subtotal: string
  discountAmount: string
  taxAmount: string
  total: string
  notes: string | null
  status: string
  createdAt: Date
  updatedAt: Date
  items: IjtLine[]
}

export interface IjtQuotation extends IjtDocument {
  validUntil: string
  termsConditions: string
  /** Signer printed on this quote; Fabrikasi prints the one in settings. */
  signatureName: string | null
}

export interface IjtInvoice extends IjtDocument {
  dueDate: string
  quotationId: string | null
  paidAmount: string
}

export interface IjtPayment {
  id: string
  invoiceId: string
  amount: string
  paidAt: string
  method: string
  reference: string | null
  notes: string | null
  createdAt: Date
}

export interface IjtReceipt {
  id: string
  number: string
  date: string
  invoiceId: string | null
  customerId: string
  amount: string
  purpose: string
}

export interface IjtCashEntry {
  id: string
  date: string
  description: string
  /** CREDIT = money in, DEBIT = money out. */
  type: string
  amount: string
  /** Running balance as the old app stored it. */
  balance: string
  category: string | null
  createdAt: Date
}

export interface IjtUser {
  name: string
  email: string
  role: string
  active: boolean
}

export interface IjtSnapshot {
  company: IjtCompany | null
  customers: IjtCustomer[]
  vendors: IjtVendor[]
  quotations: IjtQuotation[]
  invoices: IjtInvoice[]
  payments: IjtPayment[]
  receipts: IjtReceipt[]
  cashBook: IjtCashEntry[]
  /** `operational_expenses`: every row is also a cash book entry, so only counted. */
  expenses: { count: number; total: string }
  /** Rows in tables this import leaves behind, by table name. */
  otherTables: Record<string, number>
  users: IjtUser[]
}

/** Tables that are not migrated, counted so the report can say what stays behind. */
const otherTables = [
  'products',
  'raw_materials',
  'tax_invoices',
  'delivery_orders',
  'basts',
  'document_receipts',
  'purchase_orders',
  'cost_estimates',
  'leads',
  'assets',
] as const

const lineColumns = `description, quantity::text as quantity, unit, unit_price::text as "unitPrice",
  discount::text as discount, subtotal::text as subtotal`

export async function readIjtSnapshot(url: string): Promise<IjtSnapshot> {
  const db = createDb(url)
  const client = await db.$client.connect()
  const rows = async <T>(text: string) => (await client.query(text)).rows as T[]
  try {
    await client.query('begin isolation level repeatable read read only')

    const [company] = await rows<IjtCompany>(`
      select name, address, city, phone, email, website, npwp,
        bank_accounts as "bankAccounts", numbering_formats as "numberingFormats",
        pdf_signature_name as "signatureName", pdf_signature_role as "signatureRole",
        pdf_signature_image as "signatureImage"
      from company order by id limit 1`)

    const customers = await rows<IjtCustomer>(`
      select id, name, pic_name as "picName", email, phone, address, city, npwp,
        is_pkp as "isPkp", notes, created_at as "createdAt", deleted_at is not null as deleted
      from customers order by created_at, id`)

    const vendors = await rows<IjtVendor>(`
      select id, name, pic_name as "picName", email, phone, address, city, notes,
        created_at as "createdAt", deleted_at is not null as deleted
      from vendors order by created_at, id`)

    const documentColumns = `id, number, date::text as date, customer_id as "customerId",
      customer_snapshot as "customerSnapshot", subtotal::text as subtotal,
      discount_amount::text as "discountAmount", tax_amount::text as "taxAmount",
      total::text as total, notes, status::text as status,
      created_at as "createdAt", updated_at as "updatedAt"`

    const quotations = await rows<Omit<IjtQuotation, 'items'>>(`
      select ${documentColumns}, valid_until::text as "validUntil",
        terms_conditions as "termsConditions", signature_name as "signatureName"
      from quotations order by date, created_at, id`)
    const quotationItems = await rows<IjtLine & { parentId: string }>(`
      select quotation_id as "parentId", ${lineColumns}
      from quotation_items order by quotation_id, sort_order, id`)

    const invoices = await rows<Omit<IjtInvoice, 'items'>>(`
      select ${documentColumns}, due_date::text as "dueDate", quotation_id as "quotationId",
        paid_amount::text as "paidAmount"
      from invoices order by date, created_at, id`)
    const invoiceItems = await rows<IjtLine & { parentId: string }>(`
      select invoice_id as "parentId", ${lineColumns}
      from invoice_items order by invoice_id, sort_order, id`)

    const payments = await rows<IjtPayment>(`
      select id, invoice_id as "invoiceId", amount::text as amount, paid_at::text as "paidAt",
        method, reference, notes, created_at as "createdAt"
      from payments order by paid_at, created_at, id`)

    const receipts = await rows<IjtReceipt>(`
      select id, number, date::text as date, invoice_id as "invoiceId",
        customer_id as "customerId", amount::text as amount, untuk_pembayaran as purpose
      from receipts order by number`)

    const cashBook = await rows<IjtCashEntry>(`
      select id, date::text as date, description, type, amount::text as amount,
        balance::text as balance, category, created_at as "createdAt"
      from cash_book order by date, created_at, id`)

    const [expenses] = await rows<{ count: number; total: string }>(`
      select count(*)::int as count, coalesce(sum(amount), 0)::text as total
      from operational_expenses`)

    const counts: Record<string, number> = {}
    for (const table of otherTables) {
      const [exists] = await rows<{ ok: boolean }>(
        `select to_regclass('public.${table}') is not null as ok`,
      )
      if (!exists?.ok) continue
      const [row] = await rows<{ count: number }>(`select count(*)::int as count from ${table}`)
      counts[table] = row?.count ?? 0
    }

    const users = await rows<IjtUser>(`
      select name, email, role::text as role, is_active as active from users order by created_at`)

    await client.query('commit')

    const withItems = <T extends { id: string }>(
      docs: T[],
      items: (IjtLine & { parentId: string })[],
    ) =>
      docs.map((doc) => ({
        ...doc,
        items: items.filter((i) => i.parentId === doc.id).map(({ parentId: _, ...line }) => line),
      }))

    return {
      company: company ?? null,
      customers,
      vendors,
      quotations: withItems(quotations, quotationItems),
      invoices: withItems(invoices, invoiceItems),
      payments,
      receipts,
      cashBook,
      expenses: expenses ?? { count: 0, total: '0' },
      otherTables: counts,
      users,
    }
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  } finally {
    client.release()
    await db.$client.end()
  }
}
