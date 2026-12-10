import { createAssetReminders } from '@fabrikasi/core'
import { addDays, todayIn } from '@fabrikasi/core/numbering'
import { addMonths } from '@fabrikasi/core/plans'
import { withTenant } from '@fabrikasi/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '../src/db'
import { addMember, call, cleanup, json, signUpWithTenant, signUpWithTenantInfo } from './helpers'

type Due = {
  state: 'overdue' | 'soon' | 'ok' | 'none'
  days: number | null
  meterLeft: number | null
}
type Schedule = {
  id: string
  name: string
  nextDueOn: string | null
  nextDueMeter: string | null
  due: Due
  dueText: string
  lastDoneOn: string | null
}
type Service = {
  id: string
  title: string
  cost: string | null
  meterReading: string | null
  paidFromCash: boolean
  cashTransactionId: string | null
  schedule: { id: string } | null
  vendor: { id: string; name: string } | null
}
type Asset = {
  id: string
  code: string | null
  name: string
  plateNumber: string | null
  status: string
  location: string | null
  project: { id: string; name: string } | null
  purchasePrice: string | null
  meterReading: string | null
  meterReadOn: string | null
  due: Due['state']
  schedules: Schedule[]
  services: Service[]
  moves: { id: string; project: { id: string } | null; location: string | null }[]
  serviceCost: { total: string; thisYear: string } | null
}
type AssetList = {
  rows: { id: string; name: string; due: { state: string; schedule: string | null } }[]
  due: number
  value: string | null
}

const today = todayIn()
let owner = { cookie: '', orgId: '' }
let field = ''
let estimator = ''
let stranger = ''
let projectId = ''
let vendorId = ''
let pettyCash = ''
let repairs = ''

const post = <T>(
  path: string,
  body: Record<string, unknown>,
  cookie = owner.cookie,
  status = 201,
) => json<T>(call(path, { method: 'POST', cookie, body }), status)

const genset = {
  code: 'GS-01',
  name: 'Genset 10 kVA',
  category: 'power',
  brand: 'Yanmar',
  meterUnit: 'hours',
  meterReading: '1.200',
  location: 'Workshop',
  purchasePrice: '25.000.000',
}

beforeAll(async () => {
  owner = await signUpWithTenantInfo('asset-owner')
  field = await addMember(owner.cookie, 'asset-field', 'field')
  estimator = await addMember(owner.cookie, 'asset-estimator', 'estimator')
  stranger = await signUpWithTenant('asset-stranger')
  const customer = await post<{ id: string }>('/api/customers', { name: 'PT Pabrik' })
  projectId = (
    await post<{ id: string }>('/api/projects', {
      name: 'Kanopi gudang',
      customerId: customer.id,
      contractValue: '80.000.000',
      taxMode: 'none',
      terms: [{ label: 'Pelunasan', percent: '100' }],
    })
  ).id
  vendorId = (await post<{ id: string }>('/api/vendors', { name: 'Bengkel Diesel Jaya' })).id
  const accounts = await json<{ id: string }[]>(
    call('/api/cash/accounts', { cookie: owner.cookie }),
  )
  pettyCash = accounts[0]?.id ?? ''
  const categories = await json<{ id: string; direction: string }[]>(
    call('/api/cash/categories', { cookie: owner.cookie }),
  )
  repairs = categories.find((c) => c.direction === 'out')?.id ?? ''
})

afterAll(cleanup)

describe('assets API', () => {
  it('keeps track of where equipment is: the workshop or a project', async () => {
    const asset = await post<Asset>('/api/assets', genset)
    expect(asset).toMatchObject({
      code: 'GS-01',
      status: 'active',
      location: 'Workshop',
      meterReading: '1200.0',
      meterReadOn: today,
      purchasePrice: '25000000.00',
      project: null,
    })
    // Codes are unique per company, whatever the case.
    const twin = await call('/api/assets', {
      method: 'POST',
      cookie: owner.cookie,
      body: { ...genset, code: 'gs-01' },
    })
    expect(twin.status).toBe(422)

    const out = await post<Asset>(
      `/api/assets/${asset.id}/moves`,
      { date: today, projectId },
      field,
    )
    expect(out.project?.id).toBe(projectId)
    expect(out.location).toBe('Workshop')
    const again = await call(`/api/assets/${asset.id}/moves`, {
      method: 'POST',
      cookie: owner.cookie,
      body: { date: today, projectId },
    })
    expect(again.status).toBe(409)
    const atProject = await json<{ id: string; since: string }[]>(
      call(`/api/assets/project/${projectId}`, { cookie: field }),
    )
    expect(atProject).toEqual([expect.objectContaining({ id: asset.id, since: today })])

    // Back to where it's kept, unless another place is given.
    const back = await post<Asset>(`/api/assets/${asset.id}/moves`, { date: today })
    expect(back).toMatchObject({ project: null, location: 'Workshop' })
    expect(back.moves).toHaveLength(2)
    expect(
      (
        await call(`/api/assets/${asset.id}/moves/${back.moves[1]?.id}`, {
          method: 'DELETE',
          cookie: owner.cookie,
        })
      ).status,
    ).toBe(409)
    const undone = await json<Asset>(
      call(`/api/assets/${asset.id}/moves/${back.moves[0]?.id}`, {
        method: 'DELETE',
        cookie: owner.cookie,
      }),
    )
    expect(undone.project?.id).toBe(projectId)
    expect(undone.moves).toHaveLength(1)
  })

  it('brings a schedule due by hour meter, and rolls it on after the service', async () => {
    const asset = await post<Asset>('/api/assets', { ...genset, code: 'GS-02' })
    const planned = await post<Asset>(`/api/assets/${asset.id}/schedules`, {
      name: 'Ganti oli',
      intervalMeter: '250',
    })
    const oil = planned.schedules[0]
    expect(oil).toMatchObject({ nextDueMeter: '1450.0', nextDueOn: null, due: { state: 'ok' } })

    const reading = async (value: string) =>
      (
        await json<Asset>(
          call(`/api/assets/${asset.id}/meter`, {
            method: 'POST',
            cookie: field,
            body: { date: today, reading: value },
          }),
        )
      ).schedules[0]
    expect((await reading('1.420'))?.due).toMatchObject({ state: 'ok', meterLeft: 30 })
    expect((await reading('1.430'))?.due).toMatchObject({ state: 'soon', meterLeft: 20 })
    const late = await reading('1.460')
    expect(late).toMatchObject({ due: { state: 'overdue' }, dueText: 'lewat 10 jam' })
    const list = await json<AssetList>(call('/api/assets', { cookie: owner.cookie }))
    expect(list.rows.find((r) => r.id === asset.id)?.due).toMatchObject({
      state: 'overdue',
      schedule: 'Ganti oli',
    })

    const serviced = await post<Asset>(`/api/assets/${asset.id}/services`, {
      date: today,
      scheduleId: oil?.id,
      title: 'Ganti oli + filter',
      meterReading: '1.465',
      cost: '350.000',
      vendorId,
      pay: { accountId: pettyCash, categoryId: repairs },
    })
    expect(serviced.schedules[0]).toMatchObject({
      nextDueMeter: '1715.0',
      lastDoneOn: today,
      due: { state: 'ok' },
    })
    expect(serviced.meterReading).toBe('1465.0')
    const service = serviced.services[0]
    expect(service).toMatchObject({
      title: 'Ganti oli + filter',
      cost: '350000.00',
      paidFromCash: true,
      vendor: { id: vendorId, name: 'Bengkel Diesel Jaya' },
    })
    expect(serviced.serviceCost).toEqual({ total: '350000.00', thisYear: '350000.00' })
    const cash = await json<{ amount: string; direction: string; description: string }>(
      call(`/api/cash/transactions/${service?.cashTransactionId}`, { cookie: owner.cookie }),
    )
    expect(cash).toMatchObject({
      amount: '350000.00',
      direction: 'out',
      description: 'Ganti oli + filter · Genset 10 kVA',
    })

    // Field staff can't remove a service that is in the cash book; the owner removes both.
    const blocked = await call(`/api/assets/${asset.id}/services/${service?.id}`, {
      method: 'DELETE',
      cookie: field,
    })
    expect(blocked.status).toBe(403)
    const removed = await json<Asset>(
      call(`/api/assets/${asset.id}/services/${service?.id}`, {
        method: 'DELETE',
        cookie: owner.cookie,
      }),
    )
    expect(removed.services).toHaveLength(0)
    expect(
      (await call(`/api/cash/transactions/${service?.cashTransactionId}`, { cookie: owner.cookie }))
        .status,
    ).toBe(404)
  })

  it('brings date schedules due and renews them a set number of months on', async () => {
    const pickup = await post<Asset>('/api/assets', {
      name: 'Mobil Pick Up',
      category: 'vehicle',
      plateNumber: 't 8123 ab',
      meterUnit: 'km',
    })
    expect(pickup.plateNumber).toBe('T 8123 AB')
    const tax = await post<Asset>(`/api/assets/${pickup.id}/schedules`, {
      name: 'Pajak STNK tahunan',
      intervalMonths: 12,
      nextDueOn: addDays(today, 10),
    })
    expect(tax.schedules[0]).toMatchObject({
      due: { state: 'soon', days: 10 },
      dueText: '10 hari lagi',
    })
    const kir = await post<Asset>(`/api/assets/${pickup.id}/schedules`, {
      name: 'Uji KIR',
      intervalMonths: 6,
      nextDueOn: addDays(today, -3),
    })
    expect(kir.due).toBe('overdue')
    const kirId = kir.schedules[1]?.id

    const renewed = await post<Asset>(`/api/assets/${pickup.id}/services`, {
      date: today,
      scheduleId: kirId,
      title: 'Uji KIR',
      cost: '150.000',
    })
    const after = renewed.schedules.find((s) => s.id === kirId)
    expect(after?.due.state).toBe('ok')
    expect(after?.nextDueOn).toBe(addMonths(today, 6))
    expect(renewed.services[0]).toMatchObject({ paidFromCash: false, cost: '150000.00' })

    // A schedule needs a due or an interval.
    const empty = await call(`/api/assets/${pickup.id}/schedules`, {
      method: 'POST',
      cookie: owner.cookie,
      body: { name: 'Servis' },
    })
    expect(empty.status).toBe(400)

    // Retired: no service due, and it can't go out to a project.
    await json(
      call(`/api/assets/${pickup.id}`, {
        method: 'PUT',
        cookie: owner.cookie,
        body: { name: 'Mobil Pick Up', category: 'vehicle', status: 'retired', meterUnit: 'km' },
      }),
    )
    const retired = await json<Asset>(call(`/api/assets/${pickup.id}`, { cookie: owner.cookie }))
    expect(retired.due).toBe('none')
    const moved = await call(`/api/assets/${pickup.id}/moves`, {
      method: 'POST',
      cookie: owner.cookie,
      body: { date: today, projectId },
    })
    expect(moved.status).toBe(409)
  })

  it('hides money from field staff and keeps other roles and companies out', async () => {
    const asset = await post<Asset>('/api/assets', { ...genset, code: 'GS-03' })
    const seen = await json<Asset>(call(`/api/assets/${asset.id}`, { cookie: field }))
    expect(seen.purchasePrice).toBeNull()
    expect(seen.serviceCost).toBeNull()

    // Their edit leaves the price alone, and the cost they type isn't recorded.
    await json(
      call(`/api/assets/${asset.id}`, {
        method: 'PUT',
        cookie: field,
        body: { ...genset, code: 'GS-03', location: 'Gudang belakang' },
      }),
    )
    await post(
      `/api/assets/${asset.id}/services`,
      {
        date: today,
        title: 'Ganti busi',
        cost: '75.000',
      },
      field,
    )
    const mine = await json<Asset>(call(`/api/assets/${asset.id}`, { cookie: owner.cookie }))
    expect(mine).toMatchObject({ location: 'Gudang belakang', purchasePrice: '25000000.00' })
    expect(mine.services[0]).toMatchObject({ title: 'Ganti busi', cost: null })

    expect((await call('/api/assets', { cookie: estimator })).status).toBe(200)
    const create = await call('/api/assets', {
      method: 'POST',
      cookie: estimator,
      body: { name: 'Bor magnet', category: 'tool' },
    })
    expect(create.status).toBe(403)
    expect((await call(`/api/assets/${asset.id}`, { cookie: stranger })).status).toBe(404)
    const del = await call(`/api/assets/${asset.id}`, { method: 'DELETE', cookie: owner.cookie })
    expect(del.status).toBe(204)
    expect((await call(`/api/assets/${asset.id}`, { cookie: owner.cookie })).status).toBe(404)
  })

  it('reminds once when a schedule comes up and once when it is due', async () => {
    const welder = await post<Asset>('/api/assets', { name: 'Mesin las MIG', category: 'welding' })
    await post(`/api/assets/${welder.id}/schedules`, {
      name: 'Servis & bersihkan mesin',
      intervalMonths: 6,
      nextDueOn: addDays(today, 20),
    })
    const remind = (day: string) =>
      withTenant(db, owner.orgId, (tx) => createAssetReminders(tx, day))
    // Nothing from the earlier tests is due (the pick up is retired).
    expect(await remind(today)).toBeNull()
    expect(await remind(addDays(today, 7))).toEqual({ count: 1 })
    expect(await remind(addDays(today, 8))).toBeNull()
    expect(await remind(addDays(today, 20))).toEqual({ count: 1 })
    expect(await remind(addDays(today, 21))).toBeNull()

    const bell = await json<{ items: { kind: string; title: string; assetId: string | null }[] }>(
      call('/api/notifications', { cookie: field }),
    )
    expect(bell.items[0]).toMatchObject({
      kind: 'asset_service_due',
      title: 'Mesin las MIG: Servis & bersihkan mesin sudah waktunya',
      assetId: welder.id,
    })
    const estimators = await json<{ items: { kind: string }[] }>(
      call('/api/notifications', { cookie: estimator }),
    )
    expect(estimators.items.some((n) => n.kind === 'asset_service_due')).toBe(true)
  })
})
