import { describe, expect, it } from 'vitest'
import {
  appRoles,
  assignableRoles,
  can,
  permissions,
  permissionsOf,
  roleInfo,
} from '../src/permissions'

describe('permissions', () => {
  it('gives the owner everything and the admin everything but billing', () => {
    expect(permissionsOf(['owner'])).toEqual([...permissions])
    expect(permissionsOf(['admin'])).toEqual(permissions.filter((p) => p !== 'billing.manage'))
  })

  it('follows the PRD role table', () => {
    // Keuangan: penuh di kas & invoice, lihat sisanya, tanpa setting.
    expect(can(['finance'], 'cash.edit')).toBe(true)
    expect(can(['finance'], 'invoices.edit')).toBe(true)
    expect(can(['finance'], 'quotes.view')).toBe(true)
    expect(can(['finance'], 'quotes.edit')).toBe(false)
    expect(can(['finance'], 'settings.edit')).toBe(false)
    // Estimator: HPP & penawaran, lihat proyek, tanpa kas/invoice/laporan.
    expect(can(['estimator'], 'costing.edit')).toBe(true)
    expect(can(['estimator'], 'quotes.edit')).toBe(true)
    expect(can(['estimator'], 'projects.edit')).toBe(false)
    expect(can(['estimator'], 'cash.view')).toBe(false)
    expect(can(['estimator'], 'reports.view')).toBe(false)
    // Lapangan: update progress, surat jalan & BAST, catat biaya proyek, ambil material gudang.
    expect(permissionsOf(['field'])).toEqual([
      'projects.view',
      'projects.progress',
      'documents.edit',
      'cash.record',
      'stock.view',
      'stock.edit',
      'assets.view',
      'assets.edit',
    ])
    expect(can(['estimator'], 'documents.edit')).toBe(false)
    expect(can(['finance'], 'documents.edit')).toBe(true)
    // Viewer: lihat semua, ubah tidak ada.
    const viewer = permissionsOf(['viewer'])
    expect(viewer.filter((p) => /\.(edit|progress|record|manage)$/.test(p))).toEqual([])
    expect(viewer).toContain('reports.view')
  })

  it('combines several roles and ignores unknown ones', () => {
    expect(permissionsOf(['field', 'estimator'])).toEqual(
      expect.arrayContaining(['quotes.edit', 'projects.progress', 'cash.record']),
    )
    expect(permissionsOf(['boss'])).toEqual([])
    expect(permissionsOf([])).toEqual([])
  })

  it('labels every role', () => {
    for (const role of [...appRoles, 'member' as const]) expect(roleInfo[role].label).toBeTruthy()
    expect(assignableRoles).not.toContain('owner')
  })
})
