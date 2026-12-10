import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, png, signUpWithTenant, upload } from './helpers'

let owner = ''
let field = ''
let viewer = ''
let finance = ''
let projectId = ''

beforeAll(async () => {
  owner = await signUpWithTenant('perm-owner')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Izin' } }),
    201,
  )
  const project = await json<{ id: string }>(
    call('/api/projects', {
      method: 'POST',
      cookie: owner,
      body: {
        name: 'Rangka mezanin',
        customerId: customer.id,
        contractValue: '20.000.000',
        taxMode: 'none',
        terms: [{ label: 'Pelunasan', percent: '100' }],
      },
    }),
    201,
  )
  projectId = project.id
  field = await addMember(owner, 'perm-field', 'field')
  viewer = await addMember(owner, 'perm-viewer', 'viewer')
  finance = await addMember(owner, 'perm-finance', 'finance')
})

afterAll(cleanup)

describe('roles and permissions', () => {
  it('tells each member what their role allows', async () => {
    const me = await json<{ roles: string[]; permissions: string[] }>(
      call('/api/me', { cookie: field }),
    )
    expect(me.roles).toEqual(['field'])
    expect(me.permissions).toEqual([
      'projects.view',
      'projects.progress',
      'documents.edit',
      'cash.record',
      'stock.view',
      'stock.edit',
      'assets.view',
      'assets.edit',
    ])
    const mine = await json<{ permissions: string[] }>(call('/api/me', { cookie: owner }))
    expect(mine.permissions).toContain('billing.manage')
  })

  it('lets field staff move a project along without seeing money', async () => {
    expect((await call('/api/quotes', { cookie: field })).status).toBe(403)
    expect((await call('/api/customers', { cookie: field })).status).toBe(403)

    const list = await json<{ id: string; total: string | null }[]>(
      call('/api/projects', { cookie: field }),
    )
    expect(list).toEqual([expect.objectContaining({ id: projectId, total: null })])

    const detail = await json<Record<string, unknown>>(
      call(`/api/projects/${projectId}`, { cookie: field }),
    )
    expect(detail).toMatchObject({
      valueHidden: true,
      poFile: null,
      terms: [{ label: 'Pelunasan' }],
    })
    expect(detail).not.toHaveProperty('total')
    expect(detail).not.toHaveProperty('contractValue')
    expect(detail.terms).toEqual([expect.not.objectContaining({ amount: expect.anything() })])

    const moved = await json<Record<string, unknown>>(
      call(`/api/projects/${projectId}/status`, {
        method: 'POST',
        cookie: field,
        body: { status: 'fabrication' },
      }),
    )
    expect(moved).toMatchObject({ status: 'fabrication', valueHidden: true })
    expect(moved).not.toHaveProperty('total')

    const cancel = await call(`/api/projects/${projectId}/status`, {
      method: 'POST',
      cookie: field,
      body: { status: 'cancelled' },
    })
    expect(cancel.status).toBe(403)

    const edit = await call(`/api/projects/${projectId}`, {
      method: 'PUT',
      cookie: field,
      body: { name: 'Ganti' },
    })
    expect(edit.status).toBe(403)
    expect((await upload(field, { bytes: png, name: 'logo.png' }, 'logo')).status).toBe(403)
  })

  it('lets a viewer read everything but change nothing', async () => {
    await json(call('/api/quotes', { cookie: viewer }))
    await json(call('/api/customers', { cookie: viewer }))
    const detail = await json<{ valueHidden: boolean; total: string }>(
      call(`/api/projects/${projectId}`, { cookie: viewer }),
    )
    expect(detail).toMatchObject({ valueHidden: false, total: '20000000.00' })

    const writes = await Promise.all([
      call('/api/customers', { method: 'POST', cookie: viewer, body: { name: 'X' } }),
      call(`/api/projects/${projectId}/status`, {
        method: 'POST',
        cookie: viewer,
        body: { status: 'delivery' },
      }),
      call('/api/settings/company', { method: 'PUT', cookie: viewer, body: {} }),
    ])
    expect(writes.map((r) => r.status)).toEqual([403, 403, 403])
    const settings = await json<{ canEdit: boolean }>(call('/api/settings', { cookie: viewer }))
    expect(settings.canEdit).toBe(false)
  })

  it('keeps finance away from quotes and settings changes', async () => {
    await json(call('/api/quotes', { cookie: finance }))
    const create = await call('/api/quotes/defaults', { cookie: finance })
    expect(create.status).toBe(403)
    const body = await create.json()
    expect(body).toEqual({ error: 'forbidden', message: 'Peranmu tidak punya akses untuk ini' })
    const team = await json<{ canManage: boolean }>(call('/api/team', { cookie: finance }))
    expect(team.canManage).toBe(false)
  })

  it('only lets owners and admins invite, with any app role', async () => {
    const byViewer = await call('/api/auth/organization/invite-member', {
      method: 'POST',
      cookie: viewer,
      body: { email: `perm-x-${crypto.randomUUID().slice(0, 6)}@example.test`, role: 'field' },
    })
    expect(byViewer.status).toBe(403)
    const unknownRole = await call('/api/auth/organization/invite-member', {
      method: 'POST',
      cookie: owner,
      body: { email: `perm-y-${crypto.randomUUID().slice(0, 6)}@example.test`, role: 'boss' },
    })
    expect(unknownRole.status).toBe(400)
  })
})
