import { describe, expect, it } from 'vitest'
import {
  addMonths,
  checkoutTerms,
  isCreditedPeriod,
  type PaidPeriod,
  periodEnd,
  periodPrice,
  reminderLevel,
  subscriptionState,
} from '../src/plans'

const paid = (
  p: Partial<PaidPeriod> & Pick<PaidPeriod, 'periodStart' | 'periodEnd'>,
): PaidPeriod => ({
  plan: 'starter',
  cycle: 'monthly',
  subtotal: '299000',
  addons: [],
  ...p,
})

describe('periods', () => {
  it('adds months and clamps to the end of a short month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
    expect(periodEnd('2026-12-24', 'monthly')).toBe('2027-01-23')
    expect(periodEnd('2026-12-24', 'yearly')).toBe('2027-12-23')
  })

  it('gives two months free on a yearly plan', () => {
    expect(periodPrice('pro', 'monthly')).toBe(699_000)
    expect(periodPrice('pro', 'yearly')).toBe(6_990_000)
  })
})

describe('subscription state', () => {
  const trialEndsOn = '2026-12-23'

  it('is a Pro trial until the trial ends, then grace, then read-only', () => {
    const at = (today: string) =>
      subscriptionState({ trialEndsOn, suspended: false, paid: [] }, today)
    expect(at('2026-12-23')).toMatchObject({ phase: 'trial', plan: 'pro', readOnly: false })
    expect(at('2026-12-24')).toMatchObject({
      phase: 'grace',
      readOnly: false,
      graceEnd: '2026-12-30',
    })
    expect(at('2026-12-30').phase).toBe('grace')
    expect(at('2026-12-31')).toMatchObject({ phase: 'read_only', readOnly: true })
    // Deleted 90 days after read-only starts.
    expect(at('2026-12-31').deleteOn).toBe('2027-03-31')
  })

  it('follows the paid plan, and a period paid during the trial starts after it', () => {
    const p = paid({ periodStart: '2026-12-24', periodEnd: '2027-01-23' })
    const during = subscriptionState({ trialEndsOn, suspended: false, paid: [p] }, '2026-12-20')
    expect(during).toMatchObject({ phase: 'trial', plan: 'pro', accessEnd: '2027-01-23' })
    const after = subscriptionState({ trialEndsOn, suspended: false, paid: [p] }, '2026-12-24')
    expect(after).toMatchObject({ phase: 'active', plan: 'starter' })
  })

  it('takes the newest period when an upgrade overlaps the one it replaced', () => {
    const old = paid({ periodStart: '2027-01-01', periodEnd: '2027-01-09' })
    const upgrade = paid({ plan: 'bisnis', periodStart: '2027-01-10', periodEnd: '2027-02-09' })
    const s = subscriptionState(
      { trialEndsOn, suspended: false, paid: [upgrade, old] },
      '2027-01-10',
    )
    expect(s.plan).toBe('bisnis')
  })

  it('shuts a suspended tenant whatever it paid', () => {
    const s = subscriptionState({ trialEndsOn, suspended: true, paid: [] }, '2026-12-10')
    expect(s).toMatchObject({ phase: 'suspended', readOnly: true })
  })
})

describe('checkout', () => {
  it('starts a plan chosen during the trial the day after it ends', () => {
    const state = subscriptionState(
      { trialEndsOn: '2026-12-23', suspended: false, paid: [] },
      '2026-12-10',
    )
    const t = checkoutTerms(state, { plan: 'starter', cycle: 'monthly' }, '2026-12-10')
    expect(t).toMatchObject({
      periodStart: '2026-12-24',
      periodEnd: '2027-01-23',
      dueDate: '2026-12-23',
      subtotal: 299_000,
      credit: 0,
      // 12% of DPP nilai lain (11/12) = 11%.
      ppn: 32_890,
      total: 331_890,
      startsNow: false,
    })
  })

  it('starts an upgrade today and credits the unused days', () => {
    const current = paid({ periodStart: '2027-01-01', periodEnd: '2027-01-30', subtotal: '300000' })
    const state = subscriptionState(
      { trialEndsOn: '2026-12-23', suspended: false, paid: [current] },
      '2027-01-16',
    )
    const t = checkoutTerms(state, { plan: 'pro', cycle: 'monthly' }, '2027-01-16')
    // 15 of 30 days left.
    expect(t).toMatchObject({ periodStart: '2027-01-16', dueDate: '2027-01-16', credit: 150_000 })
    expect(t.total).toBe(Math.round((699_000 - 150_000) * 1.11))
    // A renewal never jumps ahead, even for a bigger plan.
    const renewal = checkoutTerms(state, { plan: 'pro', cycle: 'monthly' }, '2027-01-16', {
      renewal: true,
    })
    expect(renewal).toMatchObject({ periodStart: '2027-01-31', credit: 0, startsNow: false })
  })

  it('credits a renewal paid ahead into an upgrade and never falls back to the old plan', () => {
    // Starter paid for December and, ahead, for January; Bisnis chosen on 27 December.
    const dec = paid({ periodStart: '2026-12-01', periodEnd: '2026-12-31', subtotal: '310000' })
    const jan = paid({ periodStart: '2027-01-01', periodEnd: '2027-01-31', subtotal: '299000' })
    const state = subscriptionState(
      { trialEndsOn: '2026-11-15', suspended: false, paid: [dec, jan] },
      '2026-12-27',
    )
    expect(state.prepaid).toEqual([jan])
    const t = checkoutTerms(state, { plan: 'bisnis', cycle: 'monthly' }, '2026-12-27')
    // 5 of December's 31 days (Rp 50.000) plus all of January (Rp 299.000).
    expect(t).toMatchObject({
      periodStart: '2026-12-27',
      periodEnd: '2027-01-26',
      subtotal: 1_490_000,
      credit: 349_000,
      extraDays: 0,
      total: Math.round((1_490_000 - 349_000) * 1.11),
    })

    // Once paid, December stops the day before and January is credited (end before start).
    const after = [
      { ...dec, periodEnd: '2026-12-26' },
      { ...jan, periodEnd: '2026-12-31' },
      paid({ plan: 'bisnis', periodStart: t.periodStart, periodEnd: t.periodEnd }),
    ]
    expect(isCreditedPeriod(after[1] as PaidPeriod)).toBe(true)
    for (const day of ['2026-12-28', '2027-01-01', '2027-01-20', '2027-01-26']) {
      expect(
        subscriptionState({ trialEndsOn: '2026-11-15', suspended: false, paid: after }, day),
      ).toMatchObject({ plan: 'bisnis', phase: 'active', prepaid: [] })
    }
    const s = subscriptionState(
      { trialEndsOn: '2026-11-15', suspended: false, paid: after },
      '2027-01-20',
    )
    expect(s.accessEnd).toBe('2027-01-26')
    // The renewal after it follows on from the upgrade, not from January.
    expect(
      checkoutTerms(s, { plan: 'bisnis', cycle: 'monthly' }, '2027-01-20', { renewal: true }),
    ).toMatchObject({ periodStart: '2027-01-27', credit: 0 })
  })

  it('turns credit beyond the new price into extra days of the new plan', () => {
    // A year of Starter paid, upgraded to monthly Bisnis right at the start.
    const year = paid({
      cycle: 'yearly',
      periodStart: '2027-01-01',
      periodEnd: '2027-12-31',
      subtotal: '2990000',
    })
    const state = subscriptionState(
      { trialEndsOn: '2026-11-15', suspended: false, paid: [year] },
      '2027-01-01',
    )
    const t = checkoutTerms(state, { plan: 'bisnis', cycle: 'monthly' }, '2027-01-01')
    // Rp 2.990.000 left: Rp 1.490.000 pays January, Rp 1.500.000 buys 31 more days.
    expect(t).toMatchObject({ credit: 1_490_000, ppn: 0, total: 0, extraDays: 31 })
    expect(t.periodEnd).toBe('2027-03-03')
  })

  it('keeps a downgrade or a same-plan renewal after the periods already paid', () => {
    const dec = paid({ plan: 'pro', periodStart: '2026-12-01', periodEnd: '2026-12-31' })
    const jan = paid({ plan: 'pro', periodStart: '2027-01-01', periodEnd: '2027-01-31' })
    const state = subscriptionState(
      { trialEndsOn: '2026-11-15', suspended: false, paid: [dec, jan] },
      '2026-12-27',
    )
    for (const plan of ['starter', 'pro'] as const) {
      expect(checkoutTerms(state, { plan, cycle: 'monthly' }, '2026-12-27')).toMatchObject({
        periodStart: '2027-02-01',
        credit: 0,
        extraDays: 0,
        startsNow: false,
      })
    }
  })

  it('bills the website add-on on top of the plan and starts it today', () => {
    expect(periodPrice('starter', 'monthly', ['website'])).toBe(448_000)
    expect(periodPrice('pro', 'yearly', ['website'])).toBe(8_480_000)
    const current = paid({ periodStart: '2027-01-01', periodEnd: '2027-01-30', subtotal: '300000' })
    const state = subscriptionState(
      { trialEndsOn: '2026-12-23', suspended: false, paid: [current] },
      '2027-01-16',
    )
    expect(state.addons).toEqual([])
    // Adding an add-on to the same plan starts a new period now, like an upgrade.
    const t = checkoutTerms(
      state,
      { plan: 'starter', cycle: 'monthly', addons: ['website', 'website'] },
      '2027-01-16',
    )
    expect(t).toMatchObject({ addons: ['website'], subtotal: 448_000, credit: 150_000 })
    expect(t.startsNow).toBe(true)
    // Keeping the same add-on is a normal renewal.
    const withSite = subscriptionState(
      {
        trialEndsOn: '2026-12-23',
        suspended: false,
        paid: [{ ...current, addons: ['website'] }],
      },
      '2027-01-16',
    )
    expect(withSite.addons).toEqual(['website'])
    const same = checkoutTerms(
      withSite,
      { plan: 'starter', cycle: 'monthly', addons: ['website'] },
      '2027-01-16',
    )
    expect(same).toMatchObject({ startsNow: false, periodStart: '2027-01-31', credit: 0 })
  })

  it('includes every add-on in the trial and none once read-only', () => {
    const trial = subscriptionState(
      { trialEndsOn: '2026-12-23', suspended: false, paid: [] },
      '2026-12-10',
    )
    expect(trial.addons).toEqual(['website'])
    const lapsed = subscriptionState(
      {
        trialEndsOn: '2026-12-01',
        suspended: false,
        paid: [paid({ periodStart: '2026-11-01', periodEnd: '2026-11-30', addons: ['website'] })],
      },
      '2026-12-20',
    )
    expect(lapsed).toMatchObject({ phase: 'read_only', addons: [] })
  })

  it('restarts a read-only tenant today', () => {
    const state = subscriptionState(
      { trialEndsOn: '2026-12-01', suspended: false, paid: [] },
      '2026-12-20',
    )
    expect(state.phase).toBe('read_only')
    const t = checkoutTerms(state, { plan: 'pro', cycle: 'yearly' }, '2026-12-20')
    expect(t).toMatchObject({ periodStart: '2026-12-20', periodEnd: '2027-12-19', startsNow: true })
  })

  it('reminds a week, three days and on the day', () => {
    expect(reminderLevel('2026-12-23', '2026-12-15')).toBe(null)
    expect(reminderLevel('2026-12-23', '2026-12-16')).toBe('h7')
    expect(reminderLevel('2026-12-23', '2026-12-20')).toBe('h3')
    expect(reminderLevel('2026-12-23', '2026-12-23')).toBe('h0')
    expect(reminderLevel('2026-12-23', '2026-12-26')).toBe('h0')
  })
})
