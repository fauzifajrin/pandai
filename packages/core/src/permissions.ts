// Who may do what in a tenant. Shared by the API (enforced) and the web app
// (menus and buttons). Browser-safe: no database imports.

export const permissions = [
  /** Cost estimates (HPP), cost prices and margins. */
  'costing.view',
  'costing.edit',
  'quotes.view',
  'quotes.edit',
  /** Prospective jobs (leads) before they become quotes. */
  'leads.view',
  'leads.edit',
  'projects.view',
  /** Contract value, termin amounts and the quote behind a project. */
  'projects.value',
  /** Move a project between stages and report progress. */
  'projects.progress',
  'projects.edit',
  /** Surat jalan and BAST. */
  'documents.edit',
  'cash.view',
  /** Record a cost spent on a project (field staff). */
  'cash.record',
  'cash.edit',
  'invoices.view',
  'invoices.edit',
  'reports.view',
  'customers.view',
  'customers.edit',
  /** Suppliers and subcontractors, with what was paid to them. */
  'vendors.view',
  'vendors.edit',
  /** Purchase orders to vendors, goods received and what is still owed. */
  'purchases.view',
  'purchases.edit',
  /** Warehouse stock, material taken for projects, and leftover pieces (offcuts). */
  'stock.view',
  'stock.edit',
  /** Equipment, vehicles and property: where they are, service schedules and history. */
  'assets.view',
  'assets.edit',
  'settings.edit',
  /** The audit log: who changed what and when. */
  'audit.view',
  'team.manage',
  'billing.manage',
] as const
export type Permission = (typeof permissions)[number]

/** Roles that can be given to a member. `member` is the old catch-all "Staf". */
export const appRoles = ['owner', 'admin', 'finance', 'estimator', 'field', 'viewer'] as const
export type AppRole = (typeof appRoles)[number]
export type Role = AppRole | 'member'

const grants: Record<Role, readonly Permission[]> = {
  owner: permissions,
  admin: permissions.filter((p) => p !== 'billing.manage'),
  finance: [
    'costing.view',
    'quotes.view',
    'leads.view',
    'projects.view',
    'projects.value',
    'documents.edit',
    'cash.view',
    'cash.record',
    'cash.edit',
    'invoices.view',
    'invoices.edit',
    'reports.view',
    'customers.view',
    'customers.edit',
    'vendors.view',
    'vendors.edit',
    'purchases.view',
    'purchases.edit',
    'stock.view',
    'stock.edit',
    'assets.view',
    'assets.edit',
  ],
  estimator: [
    'costing.view',
    'costing.edit',
    'quotes.view',
    'quotes.edit',
    'leads.view',
    'leads.edit',
    'projects.view',
    'projects.value',
    'customers.view',
    'customers.edit',
    'vendors.view',
    'purchases.view',
    'stock.view',
    'assets.view',
  ],
  field: [
    'projects.view',
    'projects.progress',
    'documents.edit',
    'cash.record',
    'stock.view',
    'stock.edit',
    'assets.view',
    'assets.edit',
  ],
  viewer: [
    'costing.view',
    'quotes.view',
    'leads.view',
    'projects.view',
    'projects.value',
    'cash.view',
    'invoices.view',
    'reports.view',
    'customers.view',
    'vendors.view',
    'purchases.view',
    'stock.view',
    'assets.view',
    'audit.view',
  ],
  member: [
    'costing.view',
    'costing.edit',
    'quotes.view',
    'quotes.edit',
    'leads.view',
    'leads.edit',
    'projects.view',
    'projects.value',
    'projects.progress',
    'projects.edit',
    'documents.edit',
    'customers.view',
    'customers.edit',
    'assets.view',
  ],
}

/** Every permission held through any of the roles (a member's role may list several). */
export function permissionsOf(roles: readonly string[]): Permission[] {
  const held = new Set<Permission>()
  for (const role of roles) for (const p of grants[role as Role] ?? []) held.add(p)
  return permissions.filter((p) => held.has(p))
}

export const can = (roles: readonly string[], permission: Permission) =>
  permissionsOf(roles).includes(permission)

export const roleInfo: Record<Role, { label: string; hint: string }> = {
  owner: { label: 'Pemilik', hint: 'Akses penuh, termasuk langganan' },
  admin: { label: 'Admin', hint: 'Semua modul, pengaturan dan pengguna' },
  finance: {
    label: 'Keuangan',
    hint: 'Kas, vendor, pembelian, stok, aset, invoice, pembayaran, surat jalan & BAST; lihat penawaran & proyek',
  },
  estimator: { label: 'Estimator', hint: 'Leads, estimasi HPP dan penawaran; lihat proyek' },
  field: {
    label: 'Lapangan',
    hint: 'Update tahap proyek, surat jalan & BAST, catat biaya proyek, ambil material dan alat dari gudang',
  },
  viewer: { label: 'Viewer', hint: 'Lihat semua data tanpa mengubah, misalnya akuntan' },
  member: { label: 'Staf', hint: 'Penawaran, proyek dan pelanggan' },
}

/** Roles an owner or admin can give from the app. Ownership isn't transferable here. */
export const assignableRoles = ['admin', 'finance', 'estimator', 'field', 'viewer'] as const
export type AssignableRole = (typeof assignableRoles)[number]
