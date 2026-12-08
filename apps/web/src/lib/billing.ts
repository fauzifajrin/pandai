import { todayIn } from '@fabrikasi/core/numbering'
import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'
import { downloadWorkbook } from './excel'

export const billingQuery = queryOptions({
  queryKey: ['billing'],
  queryFn: async () => (await ok(client.api.billing.$get())).json(),
})

export type Billing = Awaited<ReturnType<NonNullable<typeof billingQuery.queryFn>>>
export type SubscriptionInvoice = Billing['invoices'][number]

/** Sheet names for the export, in the user's words. Unknown tables keep their name. */
const sheetNames: Record<string, string> = {
  members: 'Anggota tim',
  customers: 'Pelanggan',
  vendors: 'Vendor',
  quotes: 'Penawaran',
  quote_items: 'Item penawaran',
  estimates: 'Estimasi',
  estimate_versions: 'Versi estimasi',
  estimate_lines: 'Baris estimasi',
  estimate_templates: 'Template HPP',
  materials: 'Material',
  service_rates: 'Tarif upah & jasa',
  projects: 'Proyek',
  project_terms: 'Termin proyek',
  project_activities: 'Riwayat proyek',
  delivery_orders: 'Surat jalan',
  delivery_order_items: 'Item surat jalan',
  basts: 'BAST',
  invoices: 'Invoice',
  invoice_items: 'Item invoice',
  invoice_payments: 'Pembayaran invoice',
  cash_accounts: 'Akun kas',
  cash_categories: 'Kategori kas',
  cash_transactions: 'Transaksi kas',
  cash_imports: 'Impor kas',
  files: 'File',
  tenant_settings: 'Pengaturan',
  tax_rates: 'Tarif PPN',
  notifications: 'Notifikasi',
  audit_log: 'Log aktivitas',
  subscriptions: 'Langganan',
  subscription_invoices: 'Tagihan langganan',
}

const cell = (value: unknown): string | null => {
  if (value === null || value === undefined) return null
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** All of the tenant's data as one workbook, a sheet per table. */
export async function exportAllData(companyName: string) {
  const data = await (await ok(client.api.billing.export.$get())).json()
  const sheets = data.tables
    .filter((t) => t.rows.length > 0)
    .map((t) => {
      const columns = [...new Set(t.rows.flatMap((r) => Object.keys(r)))]
      return {
        name: (sheetNames[t.table] ?? t.table).slice(0, 31),
        columns,
        rows: t.rows.map((r) => columns.map((c) => cell(r[c]))),
      }
    })
  await downloadWorkbook(`Data ${companyName} ${todayIn()}.xlsx`, sheets)
}
