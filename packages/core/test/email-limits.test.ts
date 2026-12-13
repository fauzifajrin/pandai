import { describe, expect, it } from 'vitest'
import { retryWhen } from '../src/email-limits'

describe('retryWhen', () => {
  const now = new Date('2026-12-13T03:00:00Z') // 10.00 in Jakarta

  it('gives the time in Jakarta, and the day when it is not today', () => {
    expect(retryWhen(new Date('2026-12-13T07:35:00Z'), now)).toBe('pukul 14.35')
    expect(retryWhen(new Date('2026-12-14T02:10:00Z'), now)).toBe('besok pukul 09.10')
    expect(retryWhen(new Date('2026-12-16T02:10:00Z'), now)).toBe('2026-12-16 pukul 09.10')
  })
})
