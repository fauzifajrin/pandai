import { todayIn } from '@fabrikasi/core/numbering'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMember, call, cleanup, json, png, signUpWithTenant, upload } from './helpers'

type Update = {
  id: string
  percent: number | null
  workDone: string | null
  issues: string | null
  workers: number | null
  actorName: string
  photos: { id: string; name: string }[]
}
type FieldProject = {
  id: string
  number: string
  percent: number | null
  lastUpdate: { actorName: string; issues: string | null } | null
}

let owner = ''
let field = ''
let field2 = ''
let estimator = ''
let viewer = ''
let stranger = ''
let projectId = ''
const today = todayIn()

const photo = async (cookie = field, kind = 'attachment') =>
  (await json<{ id: string }>(upload(cookie, { bytes: png, name: 'progress.png' }, kind), 201)).id

const report = (body: Record<string, unknown>, cookie = field) =>
  call(`/api/field/projects/${projectId}/updates`, {
    method: 'POST',
    cookie,
    body: { date: today, ...body },
  })

beforeAll(async () => {
  owner = await signUpWithTenant('field-owner')
  field = await addMember(owner, 'field-mandor', 'field')
  field2 = await addMember(owner, 'field-mandor2', 'field')
  estimator = await addMember(owner, 'field-estimator', 'estimator')
  viewer = await addMember(owner, 'field-viewer', 'viewer')
  stranger = await signUpWithTenant('field-stranger')
  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Lapangan' } }),
    201,
  )
  projectId = (
    await json<{ id: string }>(
      call('/api/projects', {
        method: 'POST',
        cookie: owner,
        body: {
          name: 'Tangga WWTP',
          customerId: customer.id,
          contractValue: '60.000.000',
          taxMode: 'none',
          terms: [{ label: 'Pelunasan', percent: '100' }],
        },
      }),
      201,
    )
  ).id
})

afterAll(cleanup)

describe('field progress API', () => {
  it('lets the mandor report progress with photos, newest first', async () => {
    const first = await photo()
    const second = await photo()
    await json(
      report({
        percent: '30',
        workDone: 'Potong dan las stringer',
        workers: '4',
        photoIds: [first, second],
      }),
      201,
    )
    const updates = await json<Update[]>(
      report({ percent: 45, workDone: 'Pasang anak tangga lantai 1' }),
      201,
    )
    expect(updates.map((u) => u.percent)).toEqual([45, 30])
    expect(updates[1]).toMatchObject({ workers: 4, actorName: expect.any(String) })
    expect(updates[1]?.photos.map((p) => p.id)).toEqual([first, second])

    // The same photo can't sit on two reports, and a report needs something in it.
    expect((await report({ photoIds: [first] })).status).toBe(422)
    expect((await report({})).status).toBe(400)
    expect((await report({ percent: 120 })).status).toBe(400)
    // Receipts are not progress photos.
    const receipt = await photo(owner, 'receipt')
    expect((await report({ photoIds: [receipt] }, owner)).status).toBe(422)
  })

  it('shows the latest percent on the field page and the project list', async () => {
    const list = await json<FieldProject[]>(call('/api/field/projects', { cookie: field }))
    expect(list.find((p) => p.id === projectId)).toMatchObject({ percent: 45 })
    const projects = await json<{ id: string; percent: number | null }[]>(
      call('/api/projects?view=active', { cookie: owner }),
    )
    expect(projects.find((p) => p.id === projectId)?.percent).toBe(45)
  })

  it('notifies the team when a report mentions a problem', async () => {
    await json(report({ issues: 'Plat bordes belum datang, pekerjaan berhenti' }), 201)
    const inbox = await json<{ items: { kind: string; title: string; body: string }[] }>(
      call('/api/notifications', { cookie: owner }),
    )
    expect(inbox.items[0]).toMatchObject({
      kind: 'project_issue',
      body: expect.stringContaining('Plat bordes belum datang'),
    })
    const fieldPage = await json<FieldProject[]>(call('/api/field/projects', { cookie: owner }))
    // The last report has no percent, so the percent still comes from the one before.
    expect(fieldPage.find((p) => p.id === projectId)).toMatchObject({
      percent: 45,
      lastUpdate: { issues: 'Plat bordes belum datang, pekerjaan berhenti' },
    })
  })

  it('lets only the author or a project editor delete a report', async () => {
    const updates = await json<Update[]>(report({ workDone: 'Salah input' }, field2), 201)
    const mine = updates[0]?.id
    const byOther = await call(`/api/field/projects/${projectId}/updates/${mine}`, {
      method: 'DELETE',
      cookie: field,
    })
    expect(byOther.status).toBe(403)
    const byAuthor = await json<Update[]>(
      call(`/api/field/projects/${projectId}/updates/${mine}`, {
        method: 'DELETE',
        cookie: field2,
      }),
    )
    expect(byAuthor.map((u) => u.id)).not.toContain(mine)
    const fieldOnes = byAuthor.filter((u) => u.workDone === 'Pasang anak tangga lantai 1')
    const byOwner = await call(`/api/field/projects/${projectId}/updates/${fieldOnes[0]?.id}`, {
      method: 'DELETE',
      cookie: owner,
    })
    expect(byOwner.status).toBe(200)
  })

  it('lets estimators and viewers read only, and keeps other tenants out', async () => {
    expect(
      (await json<Update[]>(call(`/api/field/projects/${projectId}/updates`, { cookie: viewer })))
        .length,
    ).toBeGreaterThan(0)
    expect((await report({ workDone: 'x' }, estimator)).status).toBe(403)
    expect((await report({ workDone: 'x' }, viewer)).status).toBe(403)
    const theirs = await call(`/api/field/projects/${projectId}/updates`, {
      method: 'POST',
      cookie: stranger,
      body: { date: today, workDone: 'x' },
    })
    expect(theirs.status).toBe(404)
    expect(
      await json<Update[]>(call(`/api/field/projects/${projectId}/updates`, { cookie: stranger })),
    ).toEqual([])
  })
})
