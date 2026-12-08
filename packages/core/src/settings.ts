import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { eq, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { counterPeriod, defaultDocumentCode, type NumberReset, todayIn } from './numbering'
import type { CompanyProfile, DocumentSettings } from './schemas'

const { documentCounters, organization, tenantSettings } = schema

const currentTenant = sql`current_setting('app.tenant_id', true)`

async function currentOrganization(tx: Tx) {
  const [org] = await tx
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, currentTenant))
  if (!org) throw new DomainError('not_found', 'Tenant tidak ditemukan')
  return org
}

/** The tenant's settings, created with defaults the first time they are needed. */
export async function getTenantSettings(tx: Tx) {
  const [existing] = await tx.select().from(tenantSettings).limit(1)
  if (existing) return existing

  const org = await currentOrganization(tx)
  await tx
    .insert(tenantSettings)
    .values({ documentCode: defaultDocumentCode(org.name) })
    .onConflictDoNothing()
  const [created] = await tx.select().from(tenantSettings).limit(1)
  if (!created) throw new Error('getTenantSettings: settings row missing after insert')
  return created
}

/**
 * Next running number for a document type in a period ('' when it never resets).
 * The row lock taken by the upsert serializes concurrent requests, so two
 * documents never draw the same number.
 */
export async function nextSequence(tx: Tx, docType: string, period = '') {
  const [row] = await tx
    .insert(documentCounters)
    .values({ docType, period, lastValue: 1 })
    .onConflictDoUpdate({
      target: [documentCounters.tenantId, documentCounters.docType, documentCounters.period],
      set: { lastValue: sql`${documentCounters.lastValue} + 1` },
    })
    .returning({ value: documentCounters.lastValue })
  if (!row) throw new Error('nextSequence: no row returned')
  return row.value
}

/** Last number drawn per reset mode for today's period, so the form can show what comes next. */
async function lastNumbers(tx: Tx, docType: string, today: string) {
  const rows = await tx
    .select({ period: documentCounters.period, lastValue: documentCounters.lastValue })
    .from(documentCounters)
    .where(eq(documentCounters.docType, docType))
  const last = (reset: NumberReset) =>
    rows.find((r) => r.period === counterPeriod(reset, today))?.lastValue ?? 0
  return { never: last('never'), yearly: last('yearly'), monthly: last('monthly') }
}

export async function getSettings(tx: Tx) {
  const s = await getTenantSettings(tx)
  const org = await currentOrganization(tx)
  const today = todayIn()
  const quoteLastNumbers = await lastNumbers(tx, 'quote', today)

  const company: CompanyProfile = {
    name: org.name,
    tagline: s.companyTagline,
    address: s.companyAddress,
    email: s.companyEmail,
    website: s.companyWebsite,
    contact: s.companyContact,
    bankName: s.bankName,
    bankAccountName: s.bankAccountName,
    bankAccountNumber: s.bankAccountNumber,
    npwp: s.npwp,
    pkpNumber: s.pkpNumber,
    signerName: s.signerName,
    signerTitle: s.signerTitle,
  }
  const documents: DocumentSettings = {
    documentCode: s.documentCode,
    quoteNumberFormat: s.quoteNumberFormat,
    quoteNumberReset: s.quoteNumberReset,
    quoteNextNumber: quoteLastNumbers[s.quoteNumberReset] + 1,
    quoteValidityDays: s.quoteValidityDays,
    quoteTerms: s.quoteTerms,
    taxMode: s.taxMode,
  }
  return { company, documents, quoteLastNumbers, taxRate: s.taxRate, today }
}

export async function updateCompanyProfile(tx: Tx, data: CompanyProfile) {
  await getTenantSettings(tx)
  const { name, ...profile } = data
  await tx.update(organization).set({ name }).where(eq(organization.id, currentTenant))
  await tx
    .update(tenantSettings)
    .set({
      companyTagline: profile.tagline,
      companyAddress: profile.address,
      companyEmail: profile.email,
      companyWebsite: profile.website,
      companyContact: profile.contact,
      bankName: profile.bankName,
      bankAccountName: profile.bankAccountName,
      bankAccountNumber: profile.bankAccountNumber,
      npwp: profile.npwp,
      pkpNumber: profile.pkpNumber,
      signerName: profile.signerName,
      signerTitle: profile.signerTitle,
      updatedAt: new Date(),
    })
    .where(eq(tenantSettings.tenantId, currentTenant))
  return getSettings(tx)
}

/**
 * Saves numbering and quote defaults. The counter for today's period is set so
 * the next quote gets `quoteNextNumber`; numbers already taken are skipped when
 * a quote is created, so lowering it can't produce duplicates.
 */
export async function updateDocumentSettings(tx: Tx, data: DocumentSettings) {
  await getTenantSettings(tx)
  const { quoteNextNumber, ...fields } = data
  await tx
    .update(tenantSettings)
    .set({ ...fields, updatedAt: new Date() })
    .where(eq(tenantSettings.tenantId, currentTenant))

  const period = counterPeriod(data.quoteNumberReset, todayIn())
  const lastValue = quoteNextNumber - 1
  await tx
    .insert(documentCounters)
    .values({ docType: 'quote', period, lastValue })
    .onConflictDoUpdate({
      target: [documentCounters.tenantId, documentCounters.docType, documentCounters.period],
      set: { lastValue },
    })
  return getSettings(tx)
}
