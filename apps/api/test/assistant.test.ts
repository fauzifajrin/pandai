import type { QuoteDraft } from '@fabrikasi/core/assistant'
import { createDb, schema, withTenant } from '@fabrikasi/db'
import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useTestModel } from '../src/assistant/model'
import { addMember, call, cleanup, json, signUp, signUpWithTenantInfo } from './helpers'

type Status = {
  enabled: boolean
  enabledByName: string | null
  available: boolean
  canManage: boolean
  quota: { limit: number; used: number; left: number; hourLeft: number }
}
type Conversation = {
  id: string
  title: string
  messages: {
    id: string
    role: string
    parts: { type: string; text?: string; output?: unknown }[]
    feedback: string | null
  }[]
}

const usage = {
  inputTokens: { total: 1100, noCache: 100, cacheRead: 1000, cacheWrite: 0 },
  outputTokens: { total: 50, text: 50, reasoning: 0 },
}
const finish = (unified: 'stop' | 'tool-calls') => ({
  type: 'finish',
  finishReason: { unified, raw: undefined },
  usage,
})
const say = (text: string) => ({
  stream: simulateReadableStream({
    chunks: [
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: text },
      { type: 'text-end', id: 't' },
      finish('stop'),
    ] as never[],
  }),
})
const callTool = (toolName: string, input: object) => ({
  stream: simulateReadableStream({
    chunks: [
      { type: 'tool-call', toolCallId: `call-${toolName}`, toolName, input: JSON.stringify(input) },
      finish('tool-calls'),
    ] as never[],
  }),
})

/** The model answers each call with the next scripted response. */
let model: MockLanguageModelV4
function script(...responses: ReturnType<typeof say>[]) {
  model = new MockLanguageModelV4({ doStream: responses })
}

let owner = ''
let tenantId = ''
let field = ''
let other = ''
let bajaId = ''
const admin = createDb(process.env.DATABASE_URL_ADMIN ?? '')

beforeAll(async () => {
  useTestModel(() => model)
  const info = await signUpWithTenantInfo('ai-owner')
  owner = info.cookie
  tenantId = info.orgId
  field = await addMember(owner, 'ai-field', 'field')
  other = (await signUpWithTenantInfo('ai-other')).cookie

  const customer = await json<{ id: string }>(
    call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'PT Contoh Baja' } }),
    201,
  )
  bajaId = customer.id
  const project = await json<{ id: string; terms: { id: string }[] }>(
    call('/api/projects', {
      method: 'POST',
      cookie: owner,
      body: {
        name: 'Kanopi gudang',
        customerId: customer.id,
        contractValue: '7.500.000',
        taxMode: 'none',
        terms: [{ label: 'Pelunasan', percent: '100' }],
      },
    }),
    201,
  )
  const defaults = await json<{ values: unknown }>(
    call(`/api/invoices/defaults?term=${project.terms[0]?.id}`, { cookie: owner }),
  )
  const invoice = await json<{ id: string }>(
    call('/api/invoices', { method: 'POST', cookie: owner, body: defaults.values }),
    201,
  )
  await json(
    call(`/api/invoices/${invoice.id}/status`, {
      method: 'POST',
      cookie: owner,
      body: { action: 'send' },
    }),
  )
})

afterAll(async () => {
  useTestModel(null)
  await admin.$client.end()
  await cleanup()
})

/** Asks a question and reads the whole streamed answer. */
type Asked = {
  status: number
  body: { message?: string } | null
  chunks: Record<string, unknown>[]
  conversationId: string
  text: string
}

async function ask(
  cookie: string,
  text: string,
  conversationId?: string,
  path = '/invoice',
): Promise<Asked> {
  const res = await call('/api/assistant/chat', {
    method: 'POST',
    cookie,
    body: {
      conversationId,
      path,
      message: {
        id: `u-${Math.random().toString(36).slice(2)}`,
        role: 'user',
        parts: [{ type: 'text', text }],
      },
    },
  })
  if (res.status !== 200) {
    const body = (await res.json()) as { message?: string }
    return { status: res.status, body, chunks: [], conversationId: '', text: '' }
  }
  const events = (await res.text())
    .split('\n')
    .filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]')
    .map((l) => JSON.parse(l.slice(6)) as Record<string, unknown>)
  const start = events.find((e) => e.type === 'start') as {
    messageMetadata?: { conversationId: string }
  }
  return {
    status: 200,
    body: null,
    chunks: events,
    conversationId: start?.messageMetadata?.conversationId ?? '',
    text: events
      .filter((e) => e.type === 'text-delta')
      .map((e) => e.delta)
      .join(''),
  }
}

/** Waits for the answer to be stored (it is saved after the stream ends). */
async function stored(cookie: string, id: string, messages: number) {
  for (let i = 0; i < 50; i++) {
    const c = await json<Conversation>(call(`/api/assistant/conversations/${id}`, { cookie }))
    if (c.messages.length >= messages) return c
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('answer was not stored')
}

async function usageRows() {
  return admin.select().from(schema.aiUsage).where(eq(schema.aiUsage.tenantId, tenantId))
}

describe('turning the assistant on', () => {
  it('is off until an owner or admin turns it on', async () => {
    const status = await json<Status>(call('/api/assistant', { cookie: owner }))
    expect(status).toMatchObject({ enabled: false, available: true, canManage: true })
    // A trial counts as Pro.
    expect(status.quota).toMatchObject({ limit: 300, used: 0 })

    const refused = await ask(owner, 'Siapa yang belum bayar?')
    expect(refused.status).toBe(409)
    expect(refused.body?.message).toContain('belum dinyalakan')
  })

  it('takes an owner or admin to switch it on, and records who agreed', async () => {
    const fieldStatus = await json<Status>(call('/api/assistant', { cookie: field }))
    expect(fieldStatus.canManage).toBe(false)
    const denied = await call('/api/assistant/settings', {
      method: 'PUT',
      cookie: field,
      body: { enabled: true },
    })
    expect(denied.status).toBe(403)

    const on = await json<{ enabled: boolean; enabledByName: string }>(
      call('/api/assistant/settings', { method: 'PUT', cookie: owner, body: { enabled: true } }),
    )
    expect(on).toMatchObject({ enabled: true, enabledByName: 'User ai-owner' })
    const log = await json<{ rows: { entity: string }[] }>(call('/api/audit', { cookie: owner }))
    expect(log.rows.some((r) => r.entity === 'assistant_settings')).toBe(true)
  })
})

describe('asking', () => {
  beforeEach(() => script(say('-')))

  it('looks data up with the member’s own access and links to it', async () => {
    script(
      callTool('daftar_invoice', { status: 'belum_lunas' }),
      say('PT Contoh Baja belum bayar Rp 7.500.000. [Buka invoicenya](/invoice/x)'),
    )
    const answer = await ask(owner, 'siapa aja yg blm bayar?')
    expect(answer.status).toBe(200)
    expect(answer.text).toContain('Rp 7.500.000')
    expect(answer.conversationId).toMatch(/^[0-9a-f-]{36}$/)

    // The model was told the rules, the guide and who is asking; the guide is cached.
    const first = model.doStreamCalls[0]
    const system = first?.prompt.filter((m) => m.role === 'system') ?? []
    expect(system[0]?.content).toContain('Asisten Fabrikasi')
    expect(system[0]?.content).toContain('<panduan_fabrikasi>')
    expect(system[0]?.providerOptions).toMatchObject({
      anthropic: { cacheControl: { type: 'ephemeral' } },
    })
    expect(system[1]?.content).toContain('role Pemilik')
    expect(system[1]?.content).toContain('Page open now: /invoice')
    // Claude answers with low effort and falls back when a safety check declines.
    expect(first?.providerOptions).toMatchObject({
      anthropic: { effort: 'low', fallbacks: 'default' },
    })

    // The tool's result went back to the model: the tenant's invoice, with a link.
    const toolResult = JSON.stringify(model.doStreamCalls[1]?.prompt.at(-1))
    expect(toolResult).toContain('PT Contoh Baja')
    expect(toolResult).toMatch(/\/invoice\/[0-9a-f-]{36}/)
    expect(toolResult).not.toContain('tenantId')

    const chat = await stored(owner, answer.conversationId, 2)
    expect(chat.title).toBe('siapa aja yg blm bayar?')
    expect(chat.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    const parts = chat.messages[1]?.parts ?? []
    expect(parts.some((p) => p.type === 'tool-daftar_invoice')).toBe(true)
    expect(parts.find((p) => p.type === 'text')?.text).toContain('Rp 7.500.000')
  })

  it('records the tokens and cost of each answer', async () => {
    script(say('Halo!'))
    await ask(owner, 'halo')
    let rows = await usageRows()
    for (let i = 0; i < 50 && rows.some((r) => r.status === 'pending'); i++) {
      await new Promise((r) => setTimeout(r, 50))
      rows = await usageRows()
    }
    const last = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
    expect(last).toMatchObject({
      status: 'done',
      model: 'anthropic:claude-opus-5-5',
      inputTokens: 100,
      cacheReadTokens: 1000,
      outputTokens: 50,
      steps: 1,
    })
    // 100 × $4 + 1000 × $0.20 + 50 × $20 per million tokens = $0.0016, at Rp 16.500.
    expect(Number(last?.costUsd)).toBeCloseTo(0.0016, 6)
    expect(Number(last?.costIdr)).toBeCloseTo(26.4, 2)
    const status = await json<Status>(call('/api/assistant', { cookie: owner }))
    expect(status.quota.used).toBe(rows.length)
  })

  it('sends earlier turns back as text in the same chat', async () => {
    script(say('Ada 1 invoice.'))
    const first = await ask(owner, 'berapa invoice yang belum lunas?')
    await stored(owner, first.conversationId, 2)
    script(say('Jatuh temponya 20 Jan 2026.'))
    await ask(owner, 'jatuh temponya kapan?', first.conversationId)
    const prompt = model.doStreamCalls[0]?.prompt ?? []
    const turns = prompt.filter((m) => m.role !== 'system')
    expect(turns.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
    expect(JSON.stringify(turns[1])).toContain('Ada 1 invoice.')
    const chat = await stored(owner, first.conversationId, 4)
    expect(chat.messages).toHaveLength(4)
  })

  it('offers each member only the tools their role may use', async () => {
    script(say('Kamu tidak punya akses ke data keuangan.'))
    const answer = await ask(field, 'saldo kas berapa?', undefined, '/lapangan')
    expect(answer.status).toBe(200)
    const tools = (model.doStreamCalls[0]?.tools ?? []).map((t) => t.name)
    expect(tools).toContain('daftar_proyek')
    expect(tools).not.toContain('buku_kas')
    expect(tools).not.toContain('daftar_invoice')
    expect(tools).not.toContain('saldo_kas')
    expect(tools).not.toContain('siapkan_penawaran')
    expect(tools).not.toContain('riwayat_harga')
  })
})

describe('preparing a quote', () => {
  type Prepared = { draft?: QuoteDraft; ringkasan?: Record<string, unknown>; error?: string }
  const prepared = (answer: Asked) =>
    answer.chunks.find(
      (c) => c.type === 'tool-output-available' && c.toolCallId === 'call-siapkan_penawaran',
    )?.output as Prepared
  const drafts = async () =>
    (await json<unknown[]>(call('/api/quotes?status=draft', { cookie: owner }))).length

  it('turns plain words into a draft, with an earlier price, and saves nothing', async () => {
    await json(
      call('/api/quotes', {
        method: 'POST',
        cookie: owner,
        body: {
          customerId: bajaId,
          subject: 'Railing tangga',
          issueDate: '2026-12-01',
          validUntil: '2026-12-15',
          taxMode: 'none',
          items: [
            { description: 'Railing tangga SUS 304', qty: '10', unit: 'm', unitPrice: '1.250.000' },
          ],
        },
      }),
      201,
    )
    const before = await drafts()
    script(
      callTool('riwayat_harga', { cari: 'railing' }),
      callTool('siapkan_penawaran', {
        pelanggan: 'pt contoh baja',
        perihal: 'Penawaran Harga Railing Tangga',
        item: [
          {
            uraian: 'Railing tangga SUS 304',
            rincian: 'Pipa 1,5 inch',
            qty: 12,
            satuan: 'm',
            hargaSatuan: 1250000,
          },
          { uraian: 'Pemasangan', qty: 1, satuan: 'ls' },
        ],
        pajak: 'ppn',
        syaratBayar: 'DP 50%',
      }),
      say('Draftnya siap, cek dulu ya.'),
    )
    const answer = await ask(
      owner,
      'buatin penawaran railing tangga 12 meter buat pt contoh baja, harga kayak biasa, ppn',
      undefined,
      '/penawaran',
    )
    expect(answer.status).toBe(200)

    // The earlier price went back to the model, with a link to its quote.
    const lookup = JSON.stringify(model.doStreamCalls[1]?.prompt.at(-1))
    expect(lookup).toContain('1250000')
    expect(lookup).toMatch(/\/penawaran\/[0-9a-f-]{36}/)

    const { draft, ringkasan } = prepared(answer)
    expect(draft).toMatchObject({
      customerId: bajaId,
      customerName: 'PT Contoh Baja',
      newCustomerName: null,
      subject: 'Penawaran Harga Railing Tangga',
      taxMode: 'ppn',
      paymentTerms: 'DP 50%',
      validDays: null,
      items: [
        {
          description: 'Railing tangga SUS 304',
          details: 'Pipa 1,5 inch',
          qty: '12',
          unit: 'm',
          unitPrice: '1.250.000',
          discount: '',
        },
        { description: 'Pemasangan', details: '', qty: '1', unit: 'ls', unitPrice: '' },
      ],
      // 12 × 1.250.000 = 15.000.000; PPN 12% of the full price = 1.800.000
      totals: { subtotal: '15000000.00', tax: '1800000.00', total: '16800000.00' },
    })
    expect(ringkasan).toMatchObject({ total: 'Rp 16.800.000', hargaBelumDiisi: ['Pemasangan'] })
    expect(await drafts()).toBe(before)

    // The draft is kept with the answer, so its card shows again from the history.
    const chat = await stored(owner, answer.conversationId, 2)
    const part = chat.messages[1]?.parts.find((p) => p.type === 'tool-siapkan_penawaran')
    expect((part?.output as Prepared | undefined)?.draft?.customerId).toBe(bajaId)

    // Asked to change it, the model reads back what went into the draft.
    script(say('Sudah aku ganti.'))
    await ask(owner, 'harganya jadi 1,3jt', answer.conversationId, '/penawaran')
    const turns = model.doStreamCalls[0]?.prompt.filter((m) => m.role !== 'system') ?? []
    expect(turns.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
    expect(JSON.stringify(turns[1])).toContain('Railing tangga SUS 304')
    expect(JSON.stringify(turns[1])).toContain('1250000')
  })

  it('names a customer who is new, and asks which one when several match', async () => {
    await json(
      call('/api/customers', { method: 'POST', cookie: owner, body: { name: 'CV Contoh Las' } }),
      201,
    )
    const item = [{ uraian: 'Kanopi alderon', qty: 15, satuan: 'm²', hargaSatuan: 500000 }]

    script(
      callTool('siapkan_penawaran', { pelanggan: 'Pak Andi', perihal: 'Kanopi', item }),
      say('-'),
    )
    const fresh = prepared(await ask(owner, 'kanopi 5x3 buat pak andi 500rb/m2', undefined, '/'))
    expect(fresh.draft).toMatchObject({
      customerId: '',
      customerName: 'Pak Andi',
      newCustomerName: 'Pak Andi',
      // No tax named: the business's own setting.
      taxMode: 'ppn_dpp_nilai_lain',
      totals: { subtotal: '7500000.00' },
    })

    script(
      callTool('siapkan_penawaran', { pelanggan: 'contoh', perihal: 'Kanopi', item }),
      say('-'),
    )
    const unsure = prepared(await ask(owner, 'kanopi buat contoh', undefined, '/'))
    expect(unsure.draft).toBeUndefined()
    expect(unsure.error).toContain('PT Contoh Baja')
    expect(unsure.error).toContain('CV Contoh Las')
  })
})

describe('chats', () => {
  it('belong to the member who asked', async () => {
    script(say('Siap.'))
    const answer = await ask(owner, 'tes riwayat')
    const chat = await stored(owner, answer.conversationId, 2)
    const list = await json<{ id: string }[]>(
      call('/api/assistant/conversations', { cookie: owner }),
    )
    expect(list.some((c) => c.id === chat.id)).toBe(true)

    // Not to a colleague, nor to another tenant.
    expect((await call(`/api/assistant/conversations/${chat.id}`, { cookie: field })).status).toBe(
      404,
    )
    expect((await call(`/api/assistant/conversations/${chat.id}`, { cookie: other })).status).toBe(
      404,
    )
    const continued = await ask(field, 'lanjut', chat.id)
    expect(continued.status).toBe(404)

    const answerId = chat.messages[1]?.id ?? ''
    await json(
      call(`/api/assistant/conversations/${chat.id}/messages/${answerId}/feedback`, {
        method: 'PUT',
        cookie: owner,
        body: { value: 'down' },
      }),
    )
    const rated = await json<Conversation>(
      call(`/api/assistant/conversations/${chat.id}`, { cookie: owner }),
    )
    expect(rated.messages[1]?.feedback).toBe('down')

    // Nor to the owner through the data export.
    const exported = await json<{ tables: { table: string }[] }>(
      call('/api/billing/export', { cookie: owner }),
    )
    const tables = exported.tables.map((t) => t.table)
    expect(tables).toContain('customers')
    expect(tables).not.toContain('assistant_conversations')
    expect(tables).not.toContain('assistant_messages')

    await json(call(`/api/assistant/conversations/${chat.id}`, { method: 'DELETE', cookie: owner }))
    expect((await call(`/api/assistant/conversations/${chat.id}`, { cookie: owner })).status).toBe(
      404,
    )
  })
})

describe('limits', () => {
  it('holds the hourly limit when many questions arrive at once', async () => {
    const burst = await addMember(owner, 'ai-burst', 'viewer')
    model = new MockLanguageModelV4({ doStream: async () => say('-') })
    const answers = await Promise.all(
      Array.from({ length: 36 }, (_, i) => ask(burst, `cepat ${i}`)),
    )
    const statuses = answers.map((a) => a.status)
    expect(statuses.filter((s) => s === 200)).toHaveLength(30)
    expect(statuses.filter((s) => s === 409)).toHaveLength(6)
  })

  it('stops a member after the hourly limit, and the tenant at the monthly quota', async () => {
    const fieldUser = await admin
      .select({ id: schema.member.userId, role: schema.member.role })
      .from(schema.member)
      .where(eq(schema.member.organizationId, tenantId))
    const fieldId = fieldUser.find((m) => m.role === 'field')?.id ?? ''
    await withTenant(admin, tenantId, (tx) =>
      tx.insert(schema.aiUsage).values(
        Array.from({ length: 30 }, () => ({
          userId: fieldId,
          feature: 'chat',
          model: 'x',
          status: 'done' as const,
        })),
      ),
    )
    script(say('-'))
    const hourly = await ask(field, 'lagi')
    expect(hourly.status).toBe(409)
    expect(hourly.body?.message).toContain('satu jam')

    // Earlier usage this month fills the rest of the Pro quota.
    const used = (await usageRows()).length
    await withTenant(admin, tenantId, (tx) =>
      tx.insert(schema.aiUsage).values(
        Array.from({ length: 300 - used }, () => ({
          userId: null,
          feature: 'chat',
          model: 'x',
          status: 'done' as const,
        })),
      ),
    )
    const monthly = await ask(owner, 'lagi')
    expect(monthly.status).toBe(402)
    expect(monthly.body?.message).toContain('Kuota tanya AI bulan ini')
  })
})

describe('platform settings', () => {
  it('are only for platform admins', async () => {
    expect((await call('/api/platform/assistant', { cookie: owner })).status).toBe(403)
  })

  it('let a platform admin pick the model and prices and see use per tenant', async () => {
    const s = await signUp('ai-platform')
    await admin.insert(schema.platformAdmins).values({ userId: s.userId })
    const [saved] = await admin
      .select()
      .from(schema.aiConfig)
      .where(eq(schema.aiConfig.key, 'default'))
    try {
      const before = await json<{ usage: { tenantId: string; questions: number }[] }>(
        call('/api/platform/assistant', { cookie: s.cookie }),
      )
      expect(before.usage.find((u) => u.tenantId === tenantId)?.questions).toBe(300)

      const bad = await call('/api/platform/assistant', {
        method: 'PUT',
        cookie: s.cookie,
        body: { chatModel: 'gpt-5', prices: {}, usdRate: 16_000 },
      })
      expect(bad.status).toBe(400)
      const after = await json<{ chatModel: string; prices: Record<string, { input: number }> }>(
        call('/api/platform/assistant', {
          method: 'PUT',
          cookie: s.cookie,
          body: {
            chatModel: 'anthropic:claude-sonnet-5-5',
            prices: {
              'compatible:deepseek-v4': {
                input: 0.3,
                output: 1.2,
                cacheRead: 0.03,
                cacheWrite: 0.3,
              },
            },
            usdRate: 16_000,
          },
        }),
      )
      expect(after.chatModel).toBe('anthropic:claude-sonnet-5-5')
      expect(after.prices['compatible:deepseek-v4']?.input).toBe(0.3)
      // Built-in prices stay.
      expect(after.prices['anthropic:claude-opus-5-5']?.input).toBe(4)
    } finally {
      await admin.delete(schema.aiConfig).where(eq(schema.aiConfig.key, 'default'))
      if (saved) await admin.insert(schema.aiConfig).values(saved)
      const { forgetAiConfig } = await import('../src/assistant/model')
      forgetAiConfig()
    }
  })
})
