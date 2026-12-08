import { randomUUID } from 'node:crypto'
import { createDb, schema } from '@fabrikasi/db'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, cleanup, json, signUp, signUpWithTenantInfo } from './helpers'

type Settings = {
  canEdit: boolean
  company: Record<string, string | null>
  documents: Record<string, string | number>
}

const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')
let owner = { cookie: '', userId: '', orgId: '' }
let staff = { cookie: '', userId: '' }

const profile = {
  name: 'CV Baja Sentosa',
  tagline: 'Fabrikasi baja',
  address: 'Jl. Industri 1, Bekasi',
  email: '',
  website: '',
  contact: 'Rudi · 0812',
  bankName: 'Bank Mandiri',
  bankAccountName: 'CV Baja Sentosa',
  bankAccountNumber: '123-00-0987654-3',
  bankBranch: 'KCP Cikarang',
  npwp: '0123 4567 8431 0000',
  pkpNumber: '',
  pkpDate: null,
  signerName: 'Rudi',
  signerTitle: 'Direktur',
  documentCity: 'Bekasi',
  logoFileId: null,
  signatureFileId: null,
  stampFileId: null,
}

beforeAll(async () => {
  owner = await signUpWithTenantInfo('set-owner')
  staff = await signUp('set-staff')
  // Staff joins the owner's tenant as a plain member.
  await admin.insert(schema.member).values({
    id: randomUUID(),
    organizationId: owner.orgId,
    userId: staff.userId,
    role: 'member',
  })
  await json(
    call('/api/auth/organization/set-active', {
      method: 'POST',
      cookie: staff.cookie,
      body: { organizationId: owner.orgId },
    }),
  )
})

afterAll(async () => {
  await cleanup()
  await admin.$client.end()
})

describe('settings API', () => {
  it('lets the owner read and save the company profile', async () => {
    const before = await json<Settings>(call('/api/settings', { cookie: owner.cookie }))
    expect(before.canEdit).toBe(true)
    expect(before.company.name).toBe('CV set-owner Teknik')

    const saved = await json<Settings>(
      call('/api/settings/company', { method: 'PUT', cookie: owner.cookie, body: profile }),
    )
    expect(saved.company).toEqual(profile)
  })

  it('validates document settings', async () => {
    const res = await call('/api/settings/documents', {
      method: 'PUT',
      cookie: owner.cookie,
      body: {
        documentCode: 'BS',
        quoteNumberFormat: '{####}/QUOTE',
        quoteNumberReset: 'yearly',
        quoteNextNumber: 5,
        quoteValidityDays: 14,
        quoteTerms: '',
        quoteOpening: '',
        quoteClosing: '',
        taxMode: 'ppn_dpp_nilai_lain',
      },
    })
    expect(res.status).toBe(400)
  })

  it('lets members read settings but not change them', async () => {
    const view = await json<Settings>(call('/api/settings', { cookie: staff.cookie }))
    expect(view.canEdit).toBe(false)
    expect(view.company.name).toBe('CV Baja Sentosa')

    const res = await call('/api/settings/company', {
      method: 'PUT',
      cookie: staff.cookie,
      body: { ...profile, name: 'Diambil alih' },
    })
    expect(res.status).toBe(403)
  })

  it('locks out a user removed from the tenant, even with a live session', async () => {
    await admin
      .delete(schema.member)
      .where(
        and(eq(schema.member.organizationId, owner.orgId), eq(schema.member.userId, staff.userId)),
      )

    for (const path of ['/api/settings', '/api/quotes', '/api/customers']) {
      const res = await call(path, { cookie: staff.cookie })
      expect(res.status, path).toBe(403)
    }
  })
})
