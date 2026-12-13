// Subscription plans, limits and the subscription lifecycle (trial, paid
// periods, grace, read-only). Browser-safe: the billing page and the API share it.
import { addDays } from './numbering'

export const planKeys = ['starter', 'pro', 'bisnis'] as const
export type PlanKey = (typeof planKeys)[number]

export const billingCycles = ['monthly', 'yearly'] as const
export type BillingCycle = (typeof billingCycles)[number]

/** Modules a plan may leave out. Everything else is in every plan. */
export const planFeatures = ['handovers', 'projectProfit', 'taxExport'] as const
export type PlanFeature = (typeof planFeatures)[number]

export const planFeatureLabel: Record<PlanFeature, string> = {
  handovers: 'Surat jalan & BAST',
  projectProfit: 'Laba per proyek',
  taxExport: 'Ekspor faktur pajak ke Coretax',
}

/** Paid extras on top of any plan, billed per month like the plan. */
export const addonKeys = ['website'] as const
export type AddonKey = (typeof addonKeys)[number]

export interface Addon {
  name: string
  /** Rupiah per month before PPN. */
  monthlyPrice: number
  description: string
}

/** PRD "Add-on: website company profile Rp149rb/bln". */
export const addons: Record<AddonKey, Addon> = {
  website: {
    name: 'Website company profile',
    monthlyPrice: 149_000,
    description: 'Website perusahaan dari data proyek, dengan form penawaran yang masuk ke Leads.',
  },
}

/** Add-ons in their fixed order, without duplicates or unknown keys. */
export const normalizeAddons = (keys: readonly string[]): AddonKey[] =>
  addonKeys.filter((k) => keys.includes(k))

export interface PlanLimits {
  users: number
  /** Projects in persiapan, fabrikasi or kirim/pasang. Null: no limit. */
  activeProjects: number | null
  storageBytes: number
}

export interface Plan {
  name: string
  /** Rupiah per month before PPN. */
  monthlyPrice: number
  audience: string
  limits: PlanLimits
  features: readonly PlanFeature[]
  highlights: readonly string[]
}

const GB = 1024 ** 3

/** PRD "Model bisnis & pricing". Prices are a proposal to validate in discovery. */
export const plans: Record<PlanKey, Plan> = {
  starter: {
    name: 'Starter',
    monthlyPrice: 299_000,
    audience: 'Bengkel las retail',
    limits: { users: 3, activeProjects: 10, storageBytes: 2 * GB },
    features: [],
    highlights: [
      '3 pengguna',
      '10 proyek aktif',
      'Penawaran, invoice, kwitansi, kas',
      'Storage 2 GB',
    ],
  },
  pro: {
    name: 'Pro',
    monthlyPrice: 699_000,
    audience: 'Fabrikator B2B kecil',
    limits: { users: 10, activeProjects: null, storageBytes: 10 * GB },
    features: ['handovers', 'projectProfit'],
    highlights: [
      '10 pengguna',
      'Proyek tanpa batas',
      'Template HPP, termin & retensi',
      'Surat jalan & BAST',
      'Laba per proyek',
      'Storage 10 GB',
    ],
  },
  bisnis: {
    name: 'Bisnis',
    monthlyPrice: 1_490_000,
    audience: 'Fabrikator 20–50 orang',
    limits: { users: 25, activeProjects: null, storageBytes: 50 * GB },
    features: ['handovers', 'projectProfit', 'taxExport'],
    highlights: [
      '25 pengguna',
      'Semua fitur Pro',
      'Ekspor faktur pajak ke Coretax',
      'Support prioritas',
      'Onboarding dibantu',
      'Storage 50 GB',
    ],
  },
}

const planRank: Record<PlanKey, number> = { starter: 0, pro: 1, bisnis: 2 }

export const cycleLabel: Record<BillingCycle, string> = { monthly: 'Bulanan', yearly: 'Tahunan' }

export const TRIAL_DAYS = 14
/** Days after the last paid (or trial) day before the tenant becomes read-only. */
export const GRACE_DAYS = 7
/** Days a read-only tenant's data is kept before it is deleted (PRD: UU PDP). */
export const RETENTION_DAYS = 90
/** PPN on the subscription: 12% of DPP nilai lain (11/12), i.e. 11% of the price. */
export const SUBSCRIPTION_PPN_PERCENT = 11

/** Price before PPN for one period, add-ons included. Paying yearly gets two months free. */
export const periodPrice = (plan: PlanKey, cycle: BillingCycle, extras: readonly AddonKey[] = []) =>
  (plans[plan].monthlyPrice + extras.reduce((sum, k) => sum + addons[k].monthlyPrice, 0)) *
  (cycle === 'yearly' ? 10 : 1)

export const hasFeature = (plan: PlanKey, feature: PlanFeature) =>
  plans[plan].features.includes(feature)

/** "Pro dan Bisnis": the plans that include a feature. */
export const featurePlans = (feature: PlanFeature) =>
  planKeys
    .filter((k) => plans[k].features.includes(feature))
    .map((k) => plans[k].name)
    .join(' dan ')

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Same day `months` later, clamped to the end of a shorter month (31 Jan + 1 → 28 Feb). */
export function addMonths(date: string, months: number) {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + months, 1))
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate()
  first.setUTCDate(Math.min(d, lastDay))
  return first.toISOString().slice(0, 10)
}

/** Last day of a period that starts on `start`. */
export const periodEnd = (start: string, cycle: BillingCycle) =>
  addDays(addMonths(start, cycle === 'yearly' ? 12 : 1), -1)

export type SubscriptionPhase = 'trial' | 'active' | 'grace' | 'read_only' | 'suspended'

export interface PaidPeriod {
  plan: PlanKey
  cycle: BillingCycle
  periodStart: string
  periodEnd: string
  subtotal: string
  /** Add-ons the period paid for. */
  addons: readonly AddonKey[]
}

export interface SubscriptionFacts {
  trialEndsOn: string
  suspended: boolean
  /** Paid periods, any order. */
  paid: readonly PaidPeriod[]
}

export interface SubscriptionState {
  phase: SubscriptionPhase
  /** The plan whose limits and features apply today. A trial is Pro. */
  plan: PlanKey
  /** The paid period covering today. */
  current: PaidPeriod | null
  /** Paid periods that haven't started yet (a renewal paid ahead), oldest first. */
  prepaid: PaidPeriod[]
  /** Last day with full access: the end of the trial or of the last paid period. */
  accessEnd: string
  /** Last day of the grace period; read-only starts the day after. */
  graceEnd: string
  /** Day the data is deleted if nothing is paid. */
  deleteOn: string
  /** Changes are refused: the tenant can only read, pay and export. */
  readOnly: boolean
  /** Add-ons in use today: every one during the trial, the paid ones after. */
  addons: AddonKey[]
}

/**
 * A period moved into an upgrade as credit is kept with its end before its start: it
 * was paid, but covers no day any more.
 */
export const isCreditedPeriod = (p: { periodStart: string; periodEnd: string }) =>
  p.periodEnd < p.periodStart

export function subscriptionState(facts: SubscriptionFacts, today: string): SubscriptionState {
  const live = facts.paid.filter((p) => !isCreditedPeriod(p))
  const lastPaid = [...live].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0] ?? null
  // An upgrade starts today on top of the period it replaced: the newest start wins.
  const current =
    [...live]
      .filter((p) => p.periodStart <= today && today <= p.periodEnd)
      .sort((a, b) => b.periodStart.localeCompare(a.periodStart))[0] ?? null
  const prepaid = live
    .filter((p) => p.periodStart > today)
    .sort((a, b) => a.periodStart.localeCompare(b.periodStart))
  const accessEnd =
    lastPaid && lastPaid.periodEnd > facts.trialEndsOn ? lastPaid.periodEnd : facts.trialEndsOn
  const graceEnd = addDays(accessEnd, GRACE_DAYS)
  const deleteOn = addDays(graceEnd, RETENTION_DAYS + 1)

  let phase: SubscriptionPhase
  if (facts.suspended) phase = 'suspended'
  else if (current) phase = 'active'
  else if (today <= facts.trialEndsOn) phase = 'trial'
  else if (today <= accessEnd) phase = 'active'
  else if (today <= graceEnd) phase = 'grace'
  else phase = 'read_only'

  const plan: PlanKey = phase === 'trial' ? 'pro' : (current?.plan ?? lastPaid?.plan ?? 'pro')
  const readOnly = phase === 'read_only' || phase === 'suspended'
  // During the trial a paid period can't have started yet (it follows the trial),
  // unless the tenant upgraded early; either way the trial includes everything.
  const inUse = readOnly
    ? []
    : phase === 'trial'
      ? [...addonKeys]
      : normalizeAddons((current ?? lastPaid)?.addons ?? [])
  return {
    phase,
    plan,
    current,
    prepaid,
    accessEnd,
    graceEnd,
    deleteOn,
    readOnly,
    addons: inUse,
  }
}

export interface CheckoutTerms {
  plan: PlanKey
  cycle: BillingCycle
  addons: AddonKey[]
  periodStart: string
  periodEnd: string
  /** Pay by this day. */
  dueDate: string
  subtotal: number
  /**
   * What is left of the old plan, taken off an upgrade: the unused days of the current
   * period and every period already paid ahead. At most the price; see `extraDays`.
   */
  credit: number
  /** Days added to the new period for credit beyond its price (paid ahead for longer). */
  extraDays: number
  ppn: number
  total: number
  /** The new plan starts today (an upgrade or a lapsed subscription). */
  startsNow: boolean
}

/**
 * What choosing `plan`/`cycle` (and add-ons) today costs and when it starts. An
 * upgrade, or an add-on the current period lacks, starts today with the unused
 * part of the current period credited. Anything else, and every renewal,
 * follows on from the trial or the current period; a read-only tenant starts
 * again today.
 */
export function checkoutTerms(
  state: SubscriptionState,
  choice: { plan: PlanKey; cycle: BillingCycle; addons?: readonly AddonKey[] },
  today: string,
  { renewal = false }: { renewal?: boolean } = {},
): CheckoutTerms {
  const { current } = state
  const extras = normalizeAddons(choice.addons ?? [])
  const addsAddon = current !== null && extras.some((k) => !current.addons.includes(k))
  const upgrade =
    !renewal &&
    current !== null &&
    (planRank[choice.plan] > planRank[current.plan] ||
      (planRank[choice.plan] === planRank[current.plan] && addsAddon))
  const startsNow = upgrade || state.phase === 'read_only' || state.phase === 'suspended'
  const periodStart = startsNow ? today : addDays(state.accessEnd, 1)
  const subtotal = periodPrice(choice.plan, choice.cycle, extras)
  let end = periodEnd(periodStart, choice.cycle)
  let credit = 0
  let extraDays = 0
  if (upgrade && current) {
    const length = daysBetween(current.periodStart, current.periodEnd) + 1
    const unused = daysBetween(today, current.periodEnd) + 1
    // The unused days of today's period, and every period paid ahead in full: the
    // upgrade replaces them all, so none of that money is lost.
    const left =
      Math.round((Number(current.subtotal) * unused) / length) +
      state.prepaid.reduce((sum, p) => sum + Math.round(Number(p.subtotal)), 0)
    credit = Math.min(subtotal, left)
    if (left > subtotal && subtotal > 0) {
      // More left than the new period costs: the rest buys more days of the new plan.
      const days = daysBetween(periodStart, end) + 1
      extraDays = Math.round(((left - subtotal) * days) / subtotal)
      end = addDays(end, extraDays)
    }
  }
  const taxable = subtotal - credit
  const ppn = Math.round((taxable * SUBSCRIPTION_PPN_PERCENT) / 100)
  return {
    plan: choice.plan,
    cycle: choice.cycle,
    addons: extras,
    periodStart,
    periodEnd: end,
    dueDate: periodStart > today ? addDays(periodStart, -1) : today,
    subtotal,
    credit,
    extraDays,
    ppn,
    total: taxable + ppn,
    startsNow,
  }
}

/** Which reminder is due for an open invoice: a week, three days, and on the due day. */
export function reminderLevel(dueDate: string, today: string): 'h7' | 'h3' | 'h0' | null {
  const days = daysBetween(today, dueDate)
  if (days <= 0) return 'h0'
  if (days <= 3) return 'h3'
  if (days <= 7) return 'h7'
  return null
}

export const reminderOrder = ['h7', 'h3', 'h0', 'read_only'] as const
export type ReminderLevel = (typeof reminderOrder)[number]

export const phaseLabel: Record<SubscriptionPhase, string> = {
  trial: 'Masa coba',
  active: 'Aktif',
  grace: 'Menunggu pembayaran',
  read_only: 'Baca saja',
  suspended: 'Ditangguhkan',
}
