// Settings and numbering against a real Postgres, as the runtime role under RLS.
import { randomUUID } from 'node:crypto'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  companyProfileInput,
  createCustomer,
  createProject,
  createQuote,
  documentSettingsInput,
  getSettings,
  projectInput,
  quoteDefaults,
  quoteInput,
  todayIn,
  updateCompanyProfile,
  updateDocumentSettings,
} from '../src'

const app = createDb(required('DATABASE_URL'))
const admin = createDb(required('DATABASE_URL_ADMIN'))
const run = randomUUID().slice(0, 8)
const tenant = `settings-${run}`
const other = `settings-other-${run}`
const userId = `settings-user-${run}`
let customerId = ''

const asTenant = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(app, tenant, fn)
const today = todayIn()
const nextYear = `${Number(today.slice(0, 4)) + 1}-01-05`

const quote = (issueDate: string) =>
  quoteInput.parse({
    customerId,
    subject: 'Kanopi',
    issueDate,
    validUntil: issueDate,
    taxMode: 'none',
    items: [{ description: 'Rangka', qty: '1', unit: 'ls', unitPrice: '1000000' }],
  })

const documents = (overrides: Record<string, unknown> = {}) =>
  documentSettingsInput.parse({
    documentCode: 'lpf',
    quoteNumberFormat: '{####}/QUOTE/{KODE}/{YYYY}',
    quoteNumberReset: 'yearly',
    quoteNextNumber: '13',
    quoteValidityDays: '30',
    quoteTerms: 'DP 30%',
    quoteOpening: '',
    quoteClosing: '',
    taxMode: 'ppn',
    projectNumberFormat: 'PRJ-{YYYY}-{###}',
    projectNumberReset: 'yearly',
    projectNextNumber: '1',
    invoiceNumberFormat: 'INV/{YYYY}/{MM}/{####}',
    invoiceNumberReset: 'never',
    invoiceNextNumber: '1',
    invoiceDueDays: '30',
    receiptNumberFormat: 'KW/{YYYY}/{####}',
    receiptNumberReset: 'never',
    receiptNextNumber: '1',
    deliveryNumberFormat: 'SJ/{YYYY}/{MM}/{####}',
    deliveryNumberReset: 'monthly',
    deliveryNextNumber: '1',
    bastNumberFormat: 'BAST/{YYYY}/{####}',
    bastNumberReset: 'yearly',
    bastNextNumber: '1',
    purchaseNumberFormat: 'PO/{YYYY}/{MM}/{####}',
    purchaseNumberReset: 'monthly',
    purchaseNextNumber: '1',
    purchaseTerms: '',
    constructionQualification: '',
    ...overrides,
  })

beforeAll(async () => {
  await admin.insert(schema.organization).values([
    { id: tenant, name: 'CV Logam Prima Fabrikasi', slug: tenant },
    { id: other, name: 'CV Lain', slug: other },
  ])
  await admin
    .insert(schema.user)
    .values({ id: userId, name: 'Settings Tester', email: `${userId}@example.test` })
  customerId = (await asTenant((tx) => createCustomer(tx, { name: 'PT Uji' }))).id
})

afterAll(async () => {
  await admin.delete(schema.organization).where(inArray(schema.organization.id, [tenant, other]))
  await admin.delete(schema.user).where(inArray(schema.user.id, [userId]))
  await app.$client.end()
  await admin.$client.end()
})

describe('settings', () => {
  it('starts from defaults derived from the company name', async () => {
    const s = await asTenant(getSettings)
    expect(s.company.name).toBe('CV Logam Prima Fabrikasi')
    expect(s.documents).toMatchObject({
      documentCode: 'LPF',
      quoteNumberFormat: '{####}/QUOTE/{KODE}/{ROMAN}/{YYYY}',
      quoteNumberReset: 'never',
      quoteNextNumber: 1,
      quoteValidityDays: 14,
      projectNumberFormat: 'PRJ-{YYYY}-{###}',
      projectNumberReset: 'yearly',
      projectNextNumber: 1,
      invoiceNumberFormat: 'INV/{YYYY}/{MM}/{####}',
      invoiceNumberReset: 'never',
      invoiceDueDays: 30,
      receiptNumberFormat: 'KW/{YYYY}/{####}',
      deliveryNumberFormat: 'SJ/{YYYY}/{MM}/{####}',
      deliveryNumberReset: 'monthly',
      bastNumberFormat: 'BAST/{YYYY}/{####}',
      bastNumberReset: 'yearly',
      constructionQualification: null,
    })
  })

  it('saves the company profile and renames the organization', async () => {
    const profile = companyProfileInput.parse({
      name: 'CV Logam Prima',
      tagline: 'Fabrikasi baja & stainless',
      address: 'Jl. Raya Industri No. 12, Cikarang',
      email: 'admin@logamprima.test',
      website: 'logamprima.test',
      contact: 'Rudi · 0812-0000-1234',
      bankName: 'Bank Mandiri',
      bankAccountName: 'CV Logam Prima',
      bankAccountNumber: '123-00-0987654-3',
      bankBranch: 'KCP Cikarang',
      npwp: '0123 4567 8431 0000',
      pkpNumber: 'PEM-00123/WPJ.22/KP.1603/2024',
      pkpDate: '2024-03-18',
      signerName: 'Rudi Hartono',
      signerTitle: 'Direktur',
      documentCity: 'Bekasi',
    })
    const s = await asTenant((tx) => updateCompanyProfile(tx, profile))
    expect(s.company).toEqual(profile)

    // The other tenant is untouched.
    const otherSettings = await withTenant(app, other, getSettings)
    expect(otherSettings.company.name).toBe('CV Lain')
  })

  it('rejects an NPWP with the wrong number of digits', () => {
    const result = companyProfileInput.safeParse({
      ...Object.fromEntries(Object.keys(companyProfileInput.shape).map((k) => [k, ''])),
      name: 'CV X',
      npwp: '0123 4567',
    })
    expect(result.success).toBe(false)
  })

  it('applies the number format, next number and yearly reset to new quotes', async () => {
    const s = await asTenant((tx) => updateDocumentSettings(tx, documents()))
    expect(s.documents).toMatchObject({ documentCode: 'LPF', quoteNextNumber: 13 })

    const year = today.slice(0, 4)
    const first = await asTenant((tx) => createQuote(tx, quote(today), { userId }))
    expect(first.number).toBe(`0013/QUOTE/LPF/${year}`)

    // A new year starts again at 1.
    const january = await asTenant((tx) => createQuote(tx, quote(nextYear), { userId }))
    expect(january.number).toBe(`0001/QUOTE/LPF/${nextYear.slice(0, 4)}`)

    // Quote defaults follow the settings.
    const defaults = await asTenant(quoteDefaults)
    expect(defaults).toMatchObject({ terms: 'DP 30%', taxMode: 'ppn' })
  })

  it('skips numbers that are already taken', async () => {
    await asTenant((tx) => updateDocumentSettings(tx, documents({ quoteNextNumber: 13 })))
    const next = await asTenant((tx) => createQuote(tx, quote(today), { userId }))
    expect(next.number).toBe(`0014/QUOTE/LPF/${today.slice(0, 4)}`)
  })

  it('refuses formats that would repeat numbers', () => {
    const yearlyWithoutYear = documentSettingsInput.safeParse({
      ...documents(),
      quoteNumberFormat: '{####}/QUOTE/{KODE}',
    })
    expect(yearlyWithoutYear.success).toBe(false)
    expect(yearlyWithoutYear.error?.issues[0]?.path).toEqual(['quoteNumberFormat'])
  })

  it('numbers projects with their own format and next number', async () => {
    const s = await asTenant((tx) =>
      updateDocumentSettings(
        tx,
        documents({ projectNumberFormat: 'P/{KODE}/{YY}/{####}', projectNextNumber: '7' }),
      ),
    )
    expect(s.documents).toMatchObject({ projectNextNumber: 7, projectNumberReset: 'yearly' })

    const project = await asTenant((tx) =>
      createProject(
        tx,
        projectInput.parse({
          name: 'Rangka atap',
          customerId,
          contractValue: '1000000',
          taxMode: 'none',
          terms: [],
        }),
        { userId, name: 'Settings Tester' },
      ),
    )
    expect(project.number).toBe(`P/LPF/${today.slice(2, 4)}/0007`)

    const projectWithoutYear = documentSettingsInput.safeParse({
      ...documents(),
      projectNumberFormat: 'PRJ-{###}',
    })
    expect(projectWithoutYear.error?.issues[0]?.path).toEqual(['projectNumberFormat'])
  })
})

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
