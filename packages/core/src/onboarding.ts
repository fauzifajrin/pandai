import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { asc, count, eq, ne, sql } from 'drizzle-orm'
import { ensureCostingSetup } from './estimates'
import { assertFileKind, fileSummary } from './files'
import { quoteNumber } from './numbering'
import type { Branding, BusinessProfile } from './schemas'
import { ensureServiceRates } from './service-rates'
import { getTenantSettings } from './settings'
import { type SetupStep, setupSteps } from './setup'

const {
  estimateTemplates,
  invitation,
  materials,
  member,
  organization,
  quoteLinks,
  quotes,
  tenantSettings,
} = schema

const currentTenant = sql<string>`current_setting('app.tenant_id', true)`

/** Where the tenant is in the six setup steps, with what each step's form needs. */
export async function onboardingStatus(tx: Tx) {
  const settings = await getTenantSettings(tx)
  const [org] = await tx
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, currentTenant))
  const [material] = await tx.select({ id: materials.id }).from(materials).limit(1)
  const [template] = await tx.select({ id: estimateTemplates.id }).from(estimateTemplates).limit(1)
  // The first quote, preferring one that already has a customer link.
  const [quote] = await tx
    .select({
      id: quotes.id,
      baseNumber: quotes.baseNumber,
      revision: quotes.revision,
      subject: quotes.subject,
      total: quotes.total,
      validUntil: quotes.validUntil,
      attention: quotes.attention,
      customerName: sql<string>`${quotes.customerSnapshot}->>'name'`,
      status: quotes.status,
      linkToken: quoteLinks.token,
    })
    .from(quotes)
    .leftJoin(quoteLinks, eq(quoteLinks.baseNumber, quotes.baseNumber))
    .where(ne(quotes.status, 'superseded'))
    .orderBy(sql`${quoteLinks.token} is null`, asc(quotes.createdAt))
    .limit(1)
  const firstQuote = quote
    ? (({ baseNumber, revision, ...rest }) => ({
        ...rest,
        number: quoteNumber(baseNumber, revision),
      }))(quote)
    : null
  const [members] = await tx
    .select({ n: count() })
    .from(member)
    .where(eq(member.organizationId, currentTenant))
  const [invitations] = await tx
    .select({ n: count() })
    .from(invitation)
    .where(eq(invitation.organizationId, currentTenant))

  const done: Record<SetupStep, boolean> = {
    account: true,
    business: settings.mainJobKind !== null && settings.pkp !== null,
    branding: settings.logoFileId !== null && settings.bankAccountNumber !== '',
    catalog: !!material && !!template,
    firstQuote: !!firstQuote && settings.onboardingWaTestAt !== null,
    team: (members?.n ?? 0) > 1 || (invitations?.n ?? 0) > 0,
  }
  const doneCount = setupSteps.filter((s) => done[s]).length
  return {
    steps: setupSteps.map((key) => ({ key, done: done[key] })),
    doneCount,
    complete: doneCount === setupSteps.length,
    business: {
      name: org?.name ?? '',
      mainJobKind: settings.mainJobKind,
      taxStatus:
        settings.pkp === null ? null : settings.pkp ? ('pkp' as const) : ('non_pkp' as const),
      npwp: settings.npwp,
    },
    branding: {
      logo: await fileSummary(tx, settings.logoFileId),
      bankName: settings.bankName,
      bankAccountNumber: settings.bankAccountNumber,
      bankAccountName: settings.bankAccountName,
    },
    firstQuote,
    waTestedAt: settings.onboardingWaTestAt,
  }
}

/**
 * Saves the business profile: name, main kind of job and PKP status. A non-PKP
 * shop quotes without PPN. The costing catalog and templates are seeded here,
 * so the next step is already done.
 */
export async function saveBusinessProfile(tx: Tx, data: BusinessProfile) {
  const settings = await getTenantSettings(tx)
  const pkp = data.taxStatus === 'pkp'
  await tx.update(organization).set({ name: data.name }).where(eq(organization.id, currentTenant))
  await tx
    .update(tenantSettings)
    .set({
      mainJobKind: data.mainJobKind,
      pkp,
      npwp: data.npwp || settings.npwp,
      taxMode: pkp
        ? settings.taxMode === 'none'
          ? 'ppn_dpp_nilai_lain'
          : settings.taxMode
        : 'none',
      updatedAt: new Date(),
    })
    .where(eq(tenantSettings.tenantId, currentTenant))
  await ensureCostingSetup(tx)
  await ensureServiceRates(tx)
  return onboardingStatus(tx)
}

/** Saves the logo and the bank account printed on documents. */
export async function saveBranding(tx: Tx, data: Branding) {
  await getTenantSettings(tx)
  await assertFileKind(tx, data.logoFileId, 'logo')
  await tx
    .update(tenantSettings)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(tenantSettings.tenantId, currentTenant))
  return onboardingStatus(tx)
}

/** Records that the owner sent a quote to their own WhatsApp. */
export async function markWhatsappTest(tx: Tx) {
  await getTenantSettings(tx)
  await tx
    .update(tenantSettings)
    .set({ onboardingWaTestAt: new Date() })
    .where(eq(tenantSettings.tenantId, currentTenant))
  return onboardingStatus(tx)
}
