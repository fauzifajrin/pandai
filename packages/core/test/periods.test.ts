import { describe, expect, it } from 'vitest'
import { comparedPeriod, inRange, parsePeriod, periodOf, shiftPeriod } from '../src/periods'

describe('periods', () => {
  it('reads months, quarters and years', () => {
    expect(parsePeriod('2026-02')).toEqual({
      kind: 'month',
      key: '2026-02',
      from: '2026-02-01',
      to: '2026-02-28',
    })
    expect(parsePeriod('2024-02')?.to).toBe('2024-02-29')
    expect(parsePeriod('2026-Q4')).toEqual({
      kind: 'quarter',
      key: '2026-Q4',
      from: '2026-10-01',
      to: '2026-12-31',
    })
    expect(parsePeriod('2025')).toEqual({
      kind: 'year',
      key: '2025',
      from: '2025-01-01',
      to: '2025-12-31',
    })
    for (const bad of ['2026-13', '2026-Q5', '26', '2026-1', '', null, 2026]) {
      expect(parsePeriod(bad)).toBeNull()
    }
  })

  it('finds and steps through periods', () => {
    expect(periodOf('quarter', '2026-08-17').key).toBe('2026-Q3')
    expect(periodOf('month', '2026-08-17').key).toBe('2026-08')
    expect(periodOf('year', '2026-08-17').key).toBe('2026')
    const jan = parsePeriod('2026-01')
    const q1 = parsePeriod('2026-Q1')
    const y = parsePeriod('2026')
    if (!jan || !q1 || !y) throw new Error('parse')
    expect(shiftPeriod(jan, -1).key).toBe('2025-12')
    expect(shiftPeriod(q1, -1).key).toBe('2025-Q4')
    expect(shiftPeriod(q1, 3).key).toBe('2026-Q4')
    expect(shiftPeriod(y, 1).key).toBe('2027')
  })

  it('sets a running period against as many days of the one before', () => {
    const dec = parsePeriod('2026-12')
    const q4 = parsePeriod('2026-Q4')
    const year = parsePeriod('2026')
    const mar = parsePeriod('2026-03')
    if (!dec || !q4 || !year || !mar) throw new Error('parse')
    expect(comparedPeriod(dec, '2026-12-11')).toEqual({
      key: '2026-11',
      from: '2026-11-01',
      to: '2026-11-11',
    })
    expect(comparedPeriod(q4, '2026-12-11')).toEqual({
      key: '2026-Q3',
      from: '2026-07-01',
      to: '2026-09-11',
    })
    expect(comparedPeriod(year, '2026-12-11')).toEqual({
      key: '2025',
      from: '2025-01-01',
      to: '2025-12-11',
    })
    // 31 March against February: as far as February goes.
    expect(comparedPeriod(mar, '2026-03-31').to).toBe('2026-02-28')
    // A period that is over is set against the whole one before.
    expect(comparedPeriod(dec, '2027-01-05')).toEqual({
      kind: 'month',
      key: '2026-11',
      from: '2026-11-01',
      to: '2026-11-30',
    })
  })

  it('checks dates against an open or closed range', () => {
    expect(inRange('2026-02-10', '2026-02-01', '2026-02-28')).toBe(true)
    expect(inRange('2026-03-01T01:00:00Z', '2026-02-01', '2026-02-28')).toBe(false)
    expect(inRange('2026-03-01', '2026-02-01', null)).toBe(true)
    expect(inRange(null, '2026-02-01', null)).toBe(false)
    expect(inRange(null, null, null)).toBe(true)
  })
})
