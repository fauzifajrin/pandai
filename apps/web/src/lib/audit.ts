import { formatRupiah } from '@fabrikasi/core/money'
import { infiniteQueryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { client, ok } from './api'
import { formatDate, formatTimestamp } from './quotes'

export type AuditPage = InferResponseType<typeof client.api.audit.$get, 200>
export type AuditRow = AuditPage['rows'][number]

export const auditQuery = (filter: { entity?: string; actor?: string }) =>
  infiniteQueryOptions({
    queryKey: ['audit', filter],
    queryFn: async ({ pageParam }) =>
      (
        await ok(
          client.api.audit.$get({
            query: { ...filter, ...(pageParam ? { before: pageParam } : {}) },
          }),
        )
      ).json(),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  })

/** What a person calls each logged table, and where its records open. */
type RecordPage =
  | '/penawaran/$id'
  | '/estimasi/$id'
  | '/proyek/$id'
  | '/invoice/$id'
  | '/surat-jalan/$id'
  | '/bast/$id'
  | '/leads/$id'
  | '/pembelian/$id'
  | '/stok/$id'
  | '/aset/$id'

export const auditEntities: Record<string, { label: string; to?: RecordPage; verb?: string }> = {
  quotes: { label: 'Penawaran', to: '/penawaran/$id' },
  estimates: { label: 'Estimasi', to: '/estimasi/$id' },
  projects: { label: 'Proyek', to: '/proyek/$id' },
  project_terms: { label: 'Termin proyek' },
  invoices: { label: 'Invoice', to: '/invoice/$id' },
  invoice_payments: { label: 'Pembayaran' },
  cash_transactions: { label: 'Transaksi kas' },
  cash_accounts: { label: 'Akun kas' },
  cash_categories: { label: 'Kategori kas' },
  delivery_orders: { label: 'Surat jalan', to: '/surat-jalan/$id' },
  basts: { label: 'BAST', to: '/bast/$id' },
  customers: { label: 'Pelanggan' },
  vendors: { label: 'Vendor' },
  leads: { label: 'Lead', to: '/leads/$id' },
  purchase_orders: { label: 'PO pembelian', to: '/pembelian/$id' },
  stock_items: { label: 'Barang stok', to: '/stok/$id' },
  offcuts: { label: 'Sisa potongan' },
  assets: { label: 'Aset', to: '/aset/$id' },
  asset_schedules: { label: 'Jadwal servis' },
  asset_services: { label: 'Servis aset' },
  project_updates: { label: 'Laporan lapangan' },
  materials: { label: 'Material' },
  service_rates: { label: 'Tarif upah & jasa' },
  estimate_templates: { label: 'Template HPP' },
  tenant_settings: { label: 'Pengaturan' },
  member: { label: 'Anggota tim' },
  invitation: { label: 'Undangan' },
  subscriptions: { label: 'Langganan' },
  subscription_invoices: { label: 'Tagihan langganan' },
  support_access: { label: 'Sesi support' },
  assistant_settings: { label: 'Asisten AI' },
  // Logged once per email sent, so "mengirim" reads better than "membuat".
  quote_emails: { label: 'Email penawaran', to: '/penawaran/$id', verb: 'mengirim' },
  // One entry for a whole data migration (`import-ijt`), with row counts.
  data_import: { label: 'Data', verb: 'mengimpor' },
}

export const auditActionLabel = { insert: 'membuat', update: 'mengubah', delete: 'menghapus' }

const fieldLabels: Record<string, string> = {
  status: 'Status',
  subject: 'Perihal',
  name: 'Nama',
  number: 'Nomor',
  base_number: 'Nomor',
  revision: 'Revisi',
  date: 'Tanggal',
  issue_date: 'Tanggal',
  due_date: 'Jatuh tempo',
  valid_until: 'Berlaku s.d.',
  target_date: 'Target selesai',
  amount: 'Jumlah',
  total: 'Total',
  subtotal: 'Subtotal',
  discount: 'Diskon',
  tax: 'PPN',
  tax_base: 'DPP',
  tax_mode: 'Pajak',
  tax_rate: 'Tarif PPN',
  amount_due: 'Tagihan',
  paid_amount: 'Terbayar',
  retention: 'Retensi',
  retention_percent: 'Retensi %',
  contract_value: 'Nilai kontrak',
  description: 'Keterangan',
  direction: 'Arah',
  cost_type: 'Jenis biaya',
  notes: 'Catatan',
  terms: 'Syarat',
  payment_terms: 'Pembayaran',
  attention: 'Up.',
  role: 'Peran',
  email: 'Email',
  phone: 'Telepon',
  address: 'Alamat',
  progress: 'Progress',
  percent: 'Persen',
  label: 'Label',
  price: 'Harga',
  unit_price: 'Harga satuan',
  receipt_number: 'No. kwitansi',
  withholding_kind: 'Potongan pajak',
  withholding_amount: 'Potongan',
  cancel_reason: 'Alasan batal',
  expected_date: 'Dikirim paling lambat',
  min_qty: 'Stok minimum',
  size: 'Ukuran',
  ordered_at: 'Dipesan',
  purchase_terms: 'Ketentuan PO',
  purchase_number_format: 'Format nomor PO',
  decision_note: 'Catatan pelanggan',
  quote_opening: 'Kalimat pembuka',
  quote_closing: 'Kalimat penutup',
  quote_terms: 'Syarat penawaran',
  company_tagline: 'Tagline',
  company_address: 'Alamat perusahaan',
  company_email: 'Email perusahaan',
  company_website: 'Website',
  company_contact: 'Kontak',
  bank_name: 'Bank',
  bank_branch: 'Cabang bank',
  bank_account_number: 'No. rekening',
  bank_account_name: 'Atas nama',
  npwp: 'NPWP',
  signer_name: 'Penandatangan',
  signer_title: 'Jabatan penandatangan',
  document_city: 'Kota dokumen',
  contact_name: 'PIC',
  pkp: 'PKP',
  supplies: 'Menyediakan',
  bank_account: 'No. rekening',
  bank_holder: 'Atas nama',
  active: 'Aktif',
  section: 'Bagian',
  basis: 'Dihitung',
  unit: 'Satuan',
  kind: 'Jenis',
  archived: 'Diarsipkan',
  position: 'Urutan',
  opening_balance: 'Saldo awal',
  plan: 'Paket',
  cycle: 'Siklus',
  cancel_at_period_end: 'Berhenti di akhir periode',
  // Row counts of a data import
  customers: 'Pelanggan',
  vendors: 'Vendor',
  quotes: 'Penawaran',
  invoices: 'Invoice',
  payments: 'Pembayaran',
  cash_transactions: 'Transaksi kas',
  paid_through: 'Dibayar sampai',
  trial_ends_on: 'Masa coba sampai',
  last_reminder: 'Pengingat terakhir',
  suspend_reason: 'Alasan penangguhan',
  support_access_until: 'Izin support sampai',
  enabled: 'Menyala',
  until: 'Sampai',
  to: 'Kepada',
  cc: 'Cc',
  pdf: 'Lampiran PDF',
  company: 'Perusahaan',
  location: 'Lokasi',
  job_type: 'Kebutuhan',
  quantity: 'Ukuran / jumlah',
  estimated_value: 'Perkiraan nilai',
  source: 'Sumber',
  stage: 'Tahap',
  stage_changed_at: 'Tahap berubah',
  lost_reason: 'Alasan kalah',
  follow_up_on: 'Follow-up',
  assigned_to: 'Penanggung jawab',
  quote_base_number: 'Penawaran',
  customer_id: 'Pelanggan',
}

const moneyFields = new Set([
  'amount',
  'total',
  'subtotal',
  'discount',
  'tax',
  'tax_base',
  'amount_due',
  'paid_amount',
  'retention',
  'contract_value',
  'price',
  'unit_price',
  'withholding_amount',
  'withholding_base',
  'opening_balance',
])

const valueLabels: Record<string, string> = {
  draft: 'Draft',
  sent: 'Terkirim',
  accepted: 'Disetujui',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
  superseded: 'Digantikan revisi',
  partial: 'Dibayar sebagian',
  paid: 'Lunas',
  signed: 'Ditandatangani',
  delivered: 'Diterima',
  in: 'Masuk',
  out: 'Keluar',
  owner: 'Pemilik',
  admin: 'Admin',
  finance: 'Keuangan',
  estimator: 'Estimator',
  field: 'Lapangan',
  viewer: 'Viewer',
  member: 'Staf',
  labor: 'Upah',
  subcontract: 'Subkon',
  transport: 'Transport',
  per_kg: 'Per kg berat total',
  starter: 'Starter',
  pro: 'Pro',
  bisnis: 'Bisnis',
  monthly: 'Bulanan',
  yearly: 'Tahunan',
  cash: 'Tunai',
  bank: 'Bank',
}

export const fieldLabel = (key: string) => fieldLabels[key] ?? key.replaceAll('_', ' ')

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isoDate = /^\d{4}-\d{2}-\d{2}$/
const isoTimestamp = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/

/** Ids and timestamps say nothing to a person reading the log. */
export const isHiddenField = (key: string, value: unknown) =>
  key.endsWith('_id') ||
  key.endsWith('_at') ||
  key === 'enabled_by' ||
  (typeof value === 'string' && uuid.test(value))

export function formatAuditValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak'
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value)
    if (moneyFields.has(key) && /^-?\d+(\.\d+)?$/.test(text)) return formatRupiah(text)
    if (isoDate.test(text)) return formatDate(text)
    if (isoTimestamp.test(text)) return formatTimestamp(text)
    if (uuid.test(text)) return 'diubah'
    return valueLabels[text] ?? text
  }
  const json = JSON.stringify(value)
  return json.length > 80 ? `${json.slice(0, 77)}…` : json
}
