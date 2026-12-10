import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { eq, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { assertFileKind } from './files'
import {
  counterPeriod,
  defaultDocumentCode,
  formatDocumentNumber,
  type NumberReset,
  todayIn,
} from './numbering'
import type { CompanyProfile, DocumentSettings } from './schemas'

const { documentCounters, organization, tenantSettings } = schema

const currentTenant = sql`current_setting('app.tenant_id', true)`

/** The tenant of this transaction, by the name it goes by on documents. */
export async function currentOrganization(tx: Tx) {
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

/**
 * Draws the next free document number for the document date. Numbers already
 * in use (after the format or the next number was changed in settings) are skipped.
 */
export async function allocateNumber(
  tx: Tx,
  doc: {
    docType: string
    format: string
    reset: NumberReset
    code: string
    date: string
    isTaken: (number: string) => Promise<boolean>
    label: string
  },
) {
  const period = counterPeriod(doc.reset, doc.date)
  for (let attempt = 0; attempt < 1000; attempt++) {
    const seq = await nextSequence(tx, doc.docType, period)
    const number = formatDocumentNumber(doc.format, { seq, date: doc.date, code: doc.code })
    if (!(await doc.isTaken(number))) return number
  }
  throw new DomainError(
    'invalid_state',
    `Tidak ada nomor ${doc.label} yang kosong. Cek format dan nomor berikutnya di Pengaturan.`,
  )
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
  const projectLastNumbers = await lastNumbers(tx, 'project', today)
  const invoiceLastNumbers = await lastNumbers(tx, 'invoice', today)
  const receiptLastNumbers = await lastNumbers(tx, 'receipt', today)
  const deliveryLastNumbers = await lastNumbers(tx, 'delivery', today)
  const bastLastNumbers = await lastNumbers(tx, 'bast', today)
  const purchaseLastNumbers = await lastNumbers(tx, 'purchase', today)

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
    bankBranch: s.bankBranch,
    npwp: s.npwp,
    pkpNumber: s.pkpNumber,
    pkpDate: s.pkpDate,
    signerName: s.signerName,
    signerTitle: s.signerTitle,
    documentCity: s.documentCity,
    logoFileId: s.logoFileId,
    signatureFileId: s.signatureFileId,
    stampFileId: s.stampFileId,
  }
  const documents: DocumentSettings = {
    documentCode: s.documentCode,
    quoteNumberFormat: s.quoteNumberFormat,
    quoteNumberReset: s.quoteNumberReset,
    quoteNextNumber: quoteLastNumbers[s.quoteNumberReset] + 1,
    quoteValidityDays: s.quoteValidityDays,
    quoteTerms: s.quoteTerms,
    quoteOpening: s.quoteOpening,
    quoteClosing: s.quoteClosing,
    taxMode: s.taxMode,
    projectNumberFormat: s.projectNumberFormat,
    projectNumberReset: s.projectNumberReset,
    projectNextNumber: projectLastNumbers[s.projectNumberReset] + 1,
    invoiceNumberFormat: s.invoiceNumberFormat,
    invoiceNumberReset: s.invoiceNumberReset,
    invoiceNextNumber: invoiceLastNumbers[s.invoiceNumberReset] + 1,
    invoiceDueDays: s.invoiceDueDays,
    receiptNumberFormat: s.receiptNumberFormat,
    receiptNumberReset: s.receiptNumberReset,
    receiptNextNumber: receiptLastNumbers[s.receiptNumberReset] + 1,
    deliveryNumberFormat: s.deliveryNumberFormat,
    deliveryNumberReset: s.deliveryNumberReset,
    deliveryNextNumber: deliveryLastNumbers[s.deliveryNumberReset] + 1,
    bastNumberFormat: s.bastNumberFormat,
    bastNumberReset: s.bastNumberReset,
    bastNextNumber: bastLastNumbers[s.bastNumberReset] + 1,
    purchaseNumberFormat: s.purchaseNumberFormat,
    purchaseNumberReset: s.purchaseNumberReset,
    purchaseNextNumber: purchaseLastNumbers[s.purchaseNumberReset] + 1,
    purchaseTerms: s.purchaseTerms,
    constructionQualification: s.constructionQualification,
    documentTemplate: s.documentTemplate,
    documentColor: s.documentColor,
    documentLanguage: s.documentLanguage,
  }
  return {
    company,
    documents,
    quoteLastNumbers,
    projectLastNumbers,
    invoiceLastNumbers,
    receiptLastNumbers,
    deliveryLastNumbers,
    bastLastNumbers,
    purchaseLastNumbers,
    taxRate: s.taxRate,
    today,
  }
}

/** What the PDF templates print about the company, with the ids of its images. */
export async function documentProfile(tx: Tx) {
  const s = await getTenantSettings(tx)
  const org = await currentOrganization(tx)
  return {
    name: org.name,
    tagline: s.companyTagline,
    address: s.companyAddress,
    email: s.companyEmail,
    website: s.companyWebsite,
    contact: s.companyContact,
    bankName: s.bankName,
    bankBranch: s.bankBranch,
    bankAccountNumber: s.bankAccountNumber,
    bankAccountName: s.bankAccountName,
    npwp: s.npwp,
    pkpNumber: s.pkpNumber,
    pkpDate: s.pkpDate,
    signerName: s.signerName,
    signerTitle: s.signerTitle,
    documentCity: s.documentCity,
    quoteOpening: s.quoteOpening,
    quoteClosing: s.quoteClosing,
    template: s.documentTemplate,
    color: s.documentColor,
    language: s.documentLanguage,
    logoFileId: s.logoFileId,
    signatureFileId: s.signatureFileId,
    stampFileId: s.stampFileId,
  }
}

export async function updateCompanyProfile(tx: Tx, data: CompanyProfile) {
  await getTenantSettings(tx)
  const { name, ...profile } = data
  await assertFileKind(tx, profile.logoFileId, 'logo')
  await assertFileKind(tx, profile.signatureFileId, 'signature')
  await assertFileKind(tx, profile.stampFileId, 'stamp')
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
      bankBranch: profile.bankBranch,
      npwp: profile.npwp,
      pkpNumber: profile.pkpNumber,
      pkpDate: profile.pkpDate ?? null,
      signerName: profile.signerName,
      signerTitle: profile.signerTitle,
      documentCity: profile.documentCity,
      logoFileId: profile.logoFileId,
      signatureFileId: profile.signatureFileId,
      stampFileId: profile.stampFileId,
      updatedAt: new Date(),
    })
    .where(eq(tenantSettings.tenantId, currentTenant))
  return getSettings(tx)
}

/**
 * Saves numbering and quote defaults. The counter for today's period is set so
 * the next document gets the chosen next number; numbers already taken are
 * skipped when a document is created, so lowering it can't produce duplicates.
 */
export async function updateDocumentSettings(tx: Tx, data: DocumentSettings) {
  await getTenantSettings(tx)
  const {
    quoteNextNumber,
    projectNextNumber,
    invoiceNextNumber,
    receiptNextNumber,
    deliveryNextNumber,
    bastNextNumber,
    purchaseNextNumber,
    ...fields
  } = data
  await tx
    .update(tenantSettings)
    .set({ ...fields, updatedAt: new Date() })
    .where(eq(tenantSettings.tenantId, currentTenant))

  const today = todayIn()
  await setCounter(tx, 'quote', counterPeriod(data.quoteNumberReset, today), quoteNextNumber - 1)
  await setCounter(
    tx,
    'project',
    counterPeriod(data.projectNumberReset, today),
    projectNextNumber - 1,
  )
  await setCounter(
    tx,
    'invoice',
    counterPeriod(data.invoiceNumberReset, today),
    invoiceNextNumber - 1,
  )
  await setCounter(
    tx,
    'receipt',
    counterPeriod(data.receiptNumberReset, today),
    receiptNextNumber - 1,
  )
  await setCounter(
    tx,
    'delivery',
    counterPeriod(data.deliveryNumberReset, today),
    deliveryNextNumber - 1,
  )
  await setCounter(tx, 'bast', counterPeriod(data.bastNumberReset, today), bastNextNumber - 1)
  await setCounter(
    tx,
    'purchase',
    counterPeriod(data.purchaseNumberReset, today),
    purchaseNextNumber - 1,
  )
  return getSettings(tx)
}

async function setCounter(tx: Tx, docType: string, period: string, lastValue: number) {
  await tx
    .insert(documentCounters)
    .values({ docType, period, lastValue })
    .onConflictDoUpdate({
      target: [documentCounters.tenantId, documentCounters.docType, documentCounters.period],
      set: { lastValue },
    })
}
