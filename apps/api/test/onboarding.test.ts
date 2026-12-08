import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, png, signUpWithTenant, upload } from './helpers'

type Status = {
  steps: { key: string; done: boolean }[]
  doneCount: number
  complete: boolean
  business: { name: string; mainJobKind: string | null; taxStatus: string | null }
  firstQuote: { id: string; number: string; linkToken: string | null } | null
  waTestedAt: string | null
}

let owner = ''
const done = (s: Status) => s.steps.filter((x) => x.done).map((x) => x.key)

beforeAll(async () => {
  owner = await signUpWithTenant('setup-owner')
})

afterAll(cleanup)

describe('onboarding', () => {
  it('starts a new tenant with only the account step done', async () => {
    const s = await json<Status>(call('/api/onboarding', { cookie: owner }))
    expect(s.steps.map((x) => x.key)).toEqual([
      'account',
      'business',
      'branding',
      'catalog',
      'firstQuote',
      'team',
    ])
    expect(done(s)).toEqual(['account'])
    expect(s.complete).toBe(false)
  })

  it('needs an NPWP from a PKP business', async () => {
    const res = await call('/api/onboarding/business', {
      method: 'PUT',
      cookie: owner,
      body: { name: 'CV Las Jaya', mainJobKind: 'canopy', taxStatus: 'pkp', npwp: '' },
    })
    expect(res.status).toBe(400)
  })

  it('saves the profile, sets PPN from the PKP status and seeds the catalog', async () => {
    const s = await json<Status>(
      call('/api/onboarding/business', {
        method: 'PUT',
        cookie: owner,
        body: { name: 'CV Las Jaya Abadi', mainJobKind: 'canopy', taxStatus: 'non_pkp', npwp: '' },
      }),
    )
    expect(done(s)).toEqual(['account', 'business', 'catalog'])
    expect(s.business).toMatchObject({ name: 'CV Las Jaya Abadi', taxStatus: 'non_pkp' })
    const defaults = await json<{ taxMode: string; mainJobKind: string }>(
      call('/api/quotes/defaults', { cookie: owner }),
    )
    expect(defaults).toMatchObject({ taxMode: 'none', mainJobKind: 'canopy' })
    const rates = await json<unknown[]>(call('/api/service-rates', { cookie: owner }))
    expect(rates.length).toBeGreaterThan(0)

    await json(
      call('/api/onboarding/business', {
        method: 'PUT',
        cookie: owner,
        body: {
          name: 'CV Las Jaya Abadi',
          mainJobKind: 'canopy',
          taxStatus: 'pkp',
          npwp: '01.234.567.8-901.000',
        },
      }),
    )
    const pkp = await json<{ taxMode: string }>(call('/api/quotes/defaults', { cookie: owner }))
    expect(pkp.taxMode).toBe('ppn_dpp_nilai_lain')
  })

  it('finishes branding only with a logo and a bank account', async () => {
    const bank = {
      bankName: 'BCA',
      bankAccountNumber: '873 001 2345',
      bankAccountName: 'CV Las Jaya',
    }
    const withoutLogo = await json<Status>(
      call('/api/onboarding/branding', {
        method: 'PUT',
        cookie: owner,
        body: { ...bank, logoFileId: null },
      }),
    )
    expect(done(withoutLogo)).not.toContain('branding')
    const logo = await json<{ id: string }>(
      upload(owner, { bytes: png, name: 'logo.png', type: 'image/png' }, 'logo'),
      201,
    )
    const withLogo = await json<Status>(
      call('/api/onboarding/branding', {
        method: 'PUT',
        cookie: owner,
        body: { ...bank, logoFileId: logo.id },
      }),
    )
    expect(done(withLogo)).toContain('branding')
    const settings = await json<{ company: { bankAccountNumber: string; logoFileId: string } }>(
      call('/api/settings', { cookie: owner }),
    )
    expect(settings.company).toMatchObject({
      bankAccountNumber: '873 001 2345',
      logoFileId: logo.id,
    })
  })

  it('counts the first quote once it was sent to WhatsApp as a test', async () => {
    const customer = await json<{ id: string }>(
      call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Contoh' } }),
      201,
    )
    const quote = await json<{ id: string }>(
      call('/api/quotes', {
        method: 'POST',
        cookie: owner,
        body: {
          customerId: customer.id,
          subject: 'Kanopi',
          issueDate: '2026-12-08',
          validUntil: '2026-12-22',
          taxMode: 'none',
          items: [{ description: 'Kanopi', qty: '36', unit: 'm²', unitPrice: '450.000' }],
        },
      }),
      201,
    )
    const drafted = await json<Status>(call('/api/onboarding', { cookie: owner }))
    expect(drafted.firstQuote).toMatchObject({ id: quote.id, linkToken: null })
    expect(done(drafted)).not.toContain('firstQuote')

    await json(
      call(`/api/quotes/${quote.id}/transition`, {
        method: 'POST',
        cookie: owner,
        body: { action: 'send' },
      }),
    )
    const sent = await json<Status>(call('/api/onboarding', { cookie: owner }))
    expect(sent.firstQuote?.linkToken).toEqual(expect.any(String))

    const tested = await json<Status>(
      call('/api/onboarding/whatsapp-test', { method: 'POST', cookie: owner }),
    )
    expect(tested.waTestedAt).not.toBeNull()
    expect(done(tested)).toContain('firstQuote')
  })

  it('completes once someone else is on the team, and is only for settings editors', async () => {
    const estimator = await addMember(owner, 'setup-estimator', 'estimator')
    const s = await json<Status>(call('/api/onboarding', { cookie: owner }))
    expect(s.complete).toBe(true)
    expect(s.doneCount).toBe(6)
    expect((await call('/api/onboarding', { cookie: estimator })).status).toBe(403)
  })
})

describe('auth options', () => {
  it('tells the login page whether Google sign-in is on', async () => {
    const options = await json<{ google: boolean }>(call('/api/auth-options'))
    expect(typeof options.google).toBe('boolean')
  })
})
