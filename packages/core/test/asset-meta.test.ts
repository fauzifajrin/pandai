import { describe, expect, it } from 'vitest'
import { describeDue, nextDueAfter, scheduleDue, worstDue } from '../src/asset-meta'

const today = '2026-12-10'
const plan = (s: Partial<Parameters<typeof scheduleDue>[0]>) => ({
  nextDueOn: null,
  nextDueMeter: null,
  intervalMeter: null,
  ...s,
})

describe('asset schedules', () => {
  it('comes due by date: two weeks ahead is soon, the day itself is due', () => {
    expect(scheduleDue(plan({ nextDueOn: '2026-12-25' }), null, today).state).toBe('ok')
    expect(scheduleDue(plan({ nextDueOn: '2026-12-24' }), null, today)).toEqual({
      state: 'soon',
      days: 14,
      meterLeft: null,
    })
    expect(scheduleDue(plan({ nextDueOn: today }), null, today).state).toBe('overdue')
    expect(scheduleDue(plan({}), '100', today).state).toBe('none')
  })

  it('comes due by meter within a tenth of the interval, whichever is first', () => {
    const oil = plan({ nextDueMeter: '1450', intervalMeter: '250', nextDueOn: '2027-06-01' })
    expect(scheduleDue(oil, '1424', today).state).toBe('ok')
    expect(scheduleDue(oil, '1425', today).state).toBe('soon')
    expect(scheduleDue(oil, '1450', today).state).toBe('overdue')
    // No reading yet: only the date counts.
    expect(scheduleDue(oil, null, today).state).toBe('ok')
  })

  it('rolls on from the day it was done and the reading then', () => {
    expect(nextDueAfter({ intervalMonths: 1, intervalMeter: null }, '2027-01-31', null)).toEqual({
      nextDueOn: '2027-02-28',
      nextDueMeter: null,
    })
    expect(nextDueAfter({ intervalMonths: null, intervalMeter: '5000' }, today, '41200.5')).toEqual(
      { nextDueOn: null, nextDueMeter: '46200.5' },
    )
  })

  it('says how far off it is, and picks the most pressing', () => {
    const due = scheduleDue(plan({ nextDueOn: '2026-12-07', nextDueMeter: '900' }), '880', today)
    expect(describeDue(due, 'hours')).toBe('lewat 3 hari · sisa 20 jam')
    expect(worstDue(['ok', 'soon', 'none'])).toBe('soon')
    expect(worstDue([])).toBe('none')
  })
})
