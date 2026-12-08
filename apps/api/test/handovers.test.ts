import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, pdf, png, signUpWithTenant, upload } from './helpers'

type Defaults = { values: Record<string, unknown> }
type Delivery = {
  id: string
  number: string
  status: string
  receivedBy: string | null
  signedFile: { id: string } | null
}
type Bast = { id: string; number: string; status: string; progress: number }

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())

let owner = ''
let field = ''
let finance = ''
let viewer = ''
let estimator = ''
let projectId = ''

beforeAll(async () => {
  owner = await signUpWithTenant('sj-owner')
  const customer = await json<{ id: string }>(
    call('/api/customers', {
      method: 'POST',
      cookie: owner,
      body: { name: 'PT Terima', address: 'Jl. Pabrik 1' },
    }),
    201,
  )
  const project = await json<{ id: string }>(
    call('/api/projects', {
      method: 'POST',
      cookie: owner,
      body: {
        name: 'Tangki air',
        customerId: customer.id,
        contractValue: '10.000.000',
        taxMode: 'none',
        terms: [],
      },
    }),
    201,
  )
  projectId = project.id
  field = await addMember(owner, 'sj-field', 'field')
  finance = await addMember(owner, 'sj-finance', 'finance')
  viewer = await addMember(owner, 'sj-viewer', 'viewer')
  estimator = await addMember(owner, 'sj-estimator', 'estimator')
})

afterAll(cleanup)

describe('surat jalan & BAST API', () => {
  it('lets field staff send a surat jalan and attach the signed copy', async () => {
    const defaults = await json<Defaults>(
      call(`/api/deliveries/defaults?project=${projectId}`, { cookie: field }),
    )
    const order = await json<Delivery>(
      call('/api/deliveries', {
        method: 'POST',
        cookie: field,
        body: {
          ...defaults.values,
          vehicle: 'Pickup B 1234 CD',
          items: [{ description: 'Tangki 2000 L', qty: '1', unit: 'unit' }],
        },
      }),
      201,
    )
    expect(order.status).toBe('draft')
    await json(
      call(`/api/deliveries/${order.id}/status`, {
        method: 'POST',
        cookie: field,
        body: { action: 'send' },
      }),
    )
    const scan = await json<{ id: string }>(
      upload(field, { bytes: png, name: 'sj-ttd.png' }, 'signed_document'),
      201,
    )
    const received = await json<Delivery>(
      call(`/api/deliveries/${order.id}/status`, {
        method: 'POST',
        cookie: field,
        body: {
          action: 'deliver',
          receivedBy: 'Satpam',
          receivedDate: today,
          signedFileId: scan.id,
        },
      }),
    )
    expect(received).toMatchObject({ status: 'delivered', signedFile: { id: scan.id } })

    // Everyone who sees projects can read it; viewers and estimators can't write.
    const list = await json<Delivery[]>(call('/api/deliveries', { cookie: viewer }))
    expect(list.map((d) => d.number)).toContain(order.number)
    const handovers = await json<{ deliveries: unknown[] }>(
      call(`/api/deliveries/project/${projectId}`, { cookie: estimator }),
    )
    expect(handovers.deliveries).toHaveLength(1)
    for (const cookie of [viewer, estimator]) {
      const res = await call('/api/deliveries', {
        method: 'POST',
        cookie,
        body: defaults.values,
      })
      expect(res.status).toBe(403)
    }
    expect((await call(`/api/files/${scan.id}`, { cookie: viewer })).status).toBe(200)
  })

  it('lets finance make and sign a BAST; viewers only read', async () => {
    const defaults = await json<Defaults>(
      call(`/api/basts/defaults?project=${projectId}`, { cookie: finance }),
    )
    const bast = await json<Bast>(
      call('/api/basts', {
        method: 'POST',
        cookie: finance,
        body: {
          ...defaults.values,
          party1Name: 'Pak Rudi',
          // Company profile isn't filled in this tenant.
          party2Name: 'Bu Sari',
          party2Address: 'Jl. Bengkel 2',
          location: 'Bekasi',
          progress: '100',
        },
      }),
      201,
    )
    expect(bast).toMatchObject({ status: 'draft', progress: 100 })
    const signed = await json<Bast>(
      call(`/api/basts/${bast.id}/status`, {
        method: 'POST',
        cookie: finance,
        body: { action: 'sign', signedFileId: null },
      }),
    )
    expect(signed.status).toBe('signed')
    const project = await json<{ status: string }>(
      call(`/api/projects/${projectId}`, { cookie: owner }),
    )
    expect(project.status).toBe('completed')

    const onlySigned = await json<Bast[]>(
      call(`/api/basts?project=${projectId}&status=signed`, { cookie: viewer }),
    )
    expect(onlySigned.map((b) => b.id)).toEqual([bast.id])
    const res = await call(`/api/basts/${bast.id}/status`, {
      method: 'POST',
      cookie: viewer,
      body: { action: 'cancel' },
    })
    expect(res.status).toBe(403)
  })

  it('prints surat jalan and BAST as PDF for anyone who sees the project', async () => {
    const orders = await json<Delivery[]>(
      call(`/api/deliveries?project=${projectId}`, { cookie: viewer }),
    )
    const basts = await json<Bast[]>(call(`/api/basts?project=${projectId}`, { cookie: viewer }))
    expect(orders.length).toBeGreaterThan(0)
    expect(basts.length).toBeGreaterThan(0)
    for (const order of orders) {
      const file = await pdf(call(`/api/deliveries/${order.id}/pdf`, { cookie: viewer }))
      expect(file.name).toBe(`Surat jalan ${order.number.replaceAll('/', '-')}.pdf`)
    }
    for (const bast of basts) {
      const file = await pdf(call(`/api/basts/${bast.id}/pdf`, { cookie: field }))
      expect(file.name).toBe(`BAST ${bast.number.replaceAll('/', '-')}.pdf`)
    }
  })
})
