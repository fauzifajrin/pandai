import { describe, expect, it } from 'vitest'
import { isAppPath, suggestedQuestions } from '../src/assistant-config'

describe('isAppPath', () => {
  it('accepts pages inside the app', () => {
    expect(isAppPath('/invoice/123')).toBe(true)
    expect(isAppPath('/kas?akun=abc&periode=2026-11')).toBe(true)
    expect(isAppPath('/')).toBe(true)
  })

  it('refuses links that leave the app', () => {
    expect(isAppPath('https://evil.example/x')).toBe(false)
    expect(isAppPath('//evil.example/x')).toBe(false)
    // Browsers read a backslash as a slash, so "/\host" is another site.
    expect(isAppPath('/\\evil.example/?d=secret')).toBe(false)
    expect(isAppPath('/kas\\..\\x')).toBe(false)
    expect(isAppPath('/\t/evil.example')).toBe(false)
    expect(isAppPath('/\n/evil.example')).toBe(false)
    expect(isAppPath('/\u0000x')).toBe(false)
    expect(isAppPath('javascript:alert(1)')).toBe(false)
    expect(isAppPath('kas')).toBe(false)
  })
})

describe('suggestedQuestions', () => {
  it('offers the dashboard its own questions at /dashboard', () => {
    const all = () => true
    const dashboard = suggestedQuestions('/dashboard', all)
    expect(dashboard).toContain('Apa yang perlu aku urus hari ini?')
    expect(dashboard).toEqual(suggestedQuestions('/', all))
  })
})
