// The AI assistant's data: whether a tenant uses it, members' chats, and what
// each question cost. The model calls themselves live in the API.
import type { Db, Tx } from '@fabrikasi/db'
import { schema, withTenant } from '@fabrikasi/db'
import { and, count, desc, eq, gte, lt, sum } from 'drizzle-orm'
import {
  ASSISTANT_HOURLY_LIMIT,
  assistantMonthlyQuota,
  builtInModelPrices,
  DEFAULT_CHAT_MODEL,
  type ModelPrice,
  type TokenUsage,
  usageCostUsd,
} from './assistant-config'
import { DomainError } from './errors'
import { addDays, todayIn } from './numbering'
import type { PlanKey } from './plans'

const { aiConfig, aiUsage, assistantConversations, assistantMessages, assistantSettings, user } =
  schema

/** Whether the tenant turned the assistant on, and who agreed to it. */
export async function getAssistantSettings(tx: Tx) {
  const [row] = await tx
    .select({
      enabled: assistantSettings.enabled,
      enabledAt: assistantSettings.enabledAt,
      enabledByName: user.name,
    })
    .from(assistantSettings)
    .leftJoin(user, eq(user.id, assistantSettings.enabledBy))
  return {
    enabled: row?.enabled ?? false,
    enabledAt: row?.enabledAt?.toISOString() ?? null,
    enabledByName: row?.enabledByName ?? null,
  }
}

/** Turns the assistant on (recording who agreed and when) or off. */
export async function setAssistantEnabled(tx: Tx, enabled: boolean, userId: string) {
  const values = enabled
    ? { enabled, enabledAt: new Date(), enabledBy: userId }
    : { enabled, enabledAt: null, enabledBy: null }
  await tx
    .insert(assistantSettings)
    .values(values)
    .onConflictDoUpdate({ target: assistantSettings.tenantId, set: values })
}

/** Midnight Jakarta time on the first of the month `today` falls in. */
const monthStart = (today: string) => new Date(`${today.slice(0, 7)}-01T00:00:00+07:00`)

/** Questions asked this month in the tenant, and by `userId` in the last hour. */
export async function assistantUsageCounts(tx: Tx, userId: string, now = new Date()) {
  const today = todayIn('Asia/Jakarta', now)
  const [month] = await tx
    .select({ n: count() })
    .from(aiUsage)
    .where(and(eq(aiUsage.feature, 'chat'), gte(aiUsage.createdAt, monthStart(today))))
  const [hour] = await tx
    .select({ n: count() })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.feature, 'chat'),
        eq(aiUsage.userId, userId),
        gte(aiUsage.createdAt, new Date(now.getTime() - 3_600_000)),
      ),
    )
  return { month: month?.n ?? 0, hour: hour?.n ?? 0 }
}

/** This month's quota for the plan, with what is used and what is left. */
export async function assistantQuota(tx: Tx, plan: PlanKey, userId: string, now = new Date()) {
  const used = await assistantUsageCounts(tx, userId, now)
  const limit = assistantMonthlyQuota[plan]
  return {
    limit,
    used: used.month,
    left: Math.max(0, limit - used.month),
    hourLeft: Math.max(0, ASSISTANT_HOURLY_LIMIT - used.hour),
  }
}

/** Refuses a question when the month's quota or the member's hourly limit is used up. */
export function assertQuestionAllowed(quota: Awaited<ReturnType<typeof assistantQuota>>) {
  if (quota.left <= 0) {
    throw new DomainError(
      'plan_limit',
      `Kuota tanya AI bulan ini (${quota.limit} pertanyaan) sudah habis. Kuota terisi lagi tanggal 1, atau naikkan paket di Pengaturan → Langganan.`,
    )
  }
  if (quota.hourLeft <= 0) {
    throw new DomainError(
      'invalid_state',
      `Kamu sudah bertanya ${ASSISTANT_HOURLY_LIMIT} kali dalam satu jam terakhir. Coba lagi sebentar lagi ya.`,
    )
  }
}

/** Counts a question against the quota before it is answered. Returns the usage row id. */
export async function startAiUsage(
  tx: Tx,
  { userId, model, feature }: { userId: string; model: string; feature: 'chat' },
) {
  const [row] = await tx
    .insert(aiUsage)
    .values({ userId, model, feature })
    .returning({ id: aiUsage.id })
  if (!row) throw new Error('ai_usage insert returned nothing')
  return row.id
}

/** Records what an answer cost once it has ended. */
export async function finishAiUsage(
  tx: Tx,
  id: string,
  {
    usage,
    steps,
    model,
    price,
    usdRate,
    failed = false,
  }: {
    usage: TokenUsage
    steps: number
    model: string
    price: ModelPrice | undefined
    usdRate: number
    failed?: boolean
  },
) {
  const usd = usageCostUsd(usage, price) ?? 0
  await tx
    .update(aiUsage)
    .set({
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      steps,
      costUsd: usd.toFixed(6),
      costIdr: (usd * usdRate).toFixed(2),
      status: failed ? 'error' : 'done',
    })
    .where(eq(aiUsage.id, id))
}

/** AI use in the tenant this month: questions, tokens and cost. */
export async function tenantAiUsage(tx: Tx, now = new Date()) {
  const [row] = await tx
    .select({
      questions: count(),
      inputTokens: sum(aiUsage.inputTokens),
      outputTokens: sum(aiUsage.outputTokens),
      cacheReadTokens: sum(aiUsage.cacheReadTokens),
      costUsd: sum(aiUsage.costUsd),
      costIdr: sum(aiUsage.costIdr),
    })
    .from(aiUsage)
    .where(gte(aiUsage.createdAt, monthStart(todayIn('Asia/Jakarta', now))))
  return {
    questions: row?.questions ?? 0,
    inputTokens: Number(row?.inputTokens ?? 0),
    outputTokens: Number(row?.outputTokens ?? 0),
    cacheReadTokens: Number(row?.cacheReadTokens ?? 0),
    costUsd: Number(row?.costUsd ?? 0),
    costIdr: Number(row?.costIdr ?? 0),
  }
}

// Chats

/** The member's chats, newest first. */
export async function listConversations(tx: Tx, userId: string, limit = 30) {
  return tx
    .select({
      id: assistantConversations.id,
      title: assistantConversations.title,
      updatedAt: assistantConversations.updatedAt,
    })
    .from(assistantConversations)
    .where(eq(assistantConversations.userId, userId))
    .orderBy(desc(assistantConversations.updatedAt))
    .limit(limit)
}

async function ownConversation(tx: Tx, userId: string, id: string) {
  const [row] = await tx
    .select({ id: assistantConversations.id, title: assistantConversations.title })
    .from(assistantConversations)
    .where(and(eq(assistantConversations.id, id), eq(assistantConversations.userId, userId)))
  if (!row) throw new DomainError('not_found', 'Percakapan tidak ditemukan')
  return row
}

export interface StoredMessage {
  id: string
  role: 'user' | 'assistant'
  parts: unknown[]
  feedback: 'up' | 'down' | null
}

/** One of the member's chats with its messages, oldest first. */
export async function getConversation(tx: Tx, userId: string, id: string) {
  const conversation = await ownConversation(tx, userId, id)
  const rows = await tx
    .select({
      id: assistantMessages.messageId,
      role: assistantMessages.role,
      parts: assistantMessages.parts,
      feedback: assistantMessages.feedback,
    })
    .from(assistantMessages)
    .where(eq(assistantMessages.conversationId, id))
    .orderBy(assistantMessages.createdAt, assistantMessages.id)
  return { ...conversation, messages: rows as StoredMessage[] }
}

/** Starts a chat for the member. */
export async function createConversation(tx: Tx, userId: string, title: string) {
  const [row] = await tx
    .insert(assistantConversations)
    .values({ userId, title })
    .returning({ id: assistantConversations.id })
  if (!row) throw new Error('conversation insert returned nothing')
  return row.id
}

/** Stores messages in a chat (an answer replaces its earlier partial copy) and bumps the chat. */
export async function saveMessages(
  tx: Tx,
  userId: string,
  conversationId: string,
  messages: { id: string; role: 'user' | 'assistant'; parts: unknown[] }[],
) {
  await ownConversation(tx, userId, conversationId)
  // One statement per message keeps createdAt in the order they were written.
  for (const m of messages) {
    await tx
      .insert(assistantMessages)
      .values({ conversationId, messageId: m.id, role: m.role, parts: m.parts })
      .onConflictDoUpdate({
        target: [assistantMessages.conversationId, assistantMessages.messageId],
        set: { parts: m.parts },
      })
  }
  await tx
    .update(assistantConversations)
    .set({ updatedAt: new Date() })
    .where(eq(assistantConversations.id, conversationId))
}

export async function deleteConversation(tx: Tx, userId: string, id: string) {
  await ownConversation(tx, userId, id)
  await tx.delete(assistantConversations).where(eq(assistantConversations.id, id))
}

/** Deletes every chat of the member. */
export async function deleteAllConversations(tx: Tx, userId: string) {
  await tx.delete(assistantConversations).where(eq(assistantConversations.userId, userId))
}

/** The member's thumbs up or down on an answer; null takes it back. */
export async function setMessageFeedback(
  tx: Tx,
  userId: string,
  conversationId: string,
  messageId: string,
  value: 'up' | 'down' | null,
) {
  await ownConversation(tx, userId, conversationId)
  const updated = await tx
    .update(assistantMessages)
    .set({ feedback: value })
    .where(
      and(
        eq(assistantMessages.conversationId, conversationId),
        eq(assistantMessages.messageId, messageId),
        eq(assistantMessages.role, 'assistant'),
      ),
    )
    .returning({ id: assistantMessages.id })
  if (updated.length === 0) throw new DomainError('not_found', 'Jawaban tidak ditemukan')
}

/** Deletes chats idle since before `before` (YYYY-MM-DD). Returns how many. */
export async function purgeOldConversations(tx: Tx, before: string) {
  const deleted = await tx
    .delete(assistantConversations)
    .where(lt(assistantConversations.updatedAt, new Date(`${before}T00:00:00+07:00`)))
    .returning({ id: assistantConversations.id })
  return deleted.length
}

// Platform settings

export interface AiConfig {
  chatModel: string
  /** Built-in prices with the platform's overrides on top. */
  prices: Record<string, ModelPrice>
  /** Only the overrides, as saved. */
  priceOverrides: Record<string, ModelPrice>
  usdRate: number
  updatedAt: string | null
}

/** The platform's AI settings, falling back to the defaults before anyone saved them. */
export async function getAiConfig(
  db: Db | Tx,
  fallbackModel = DEFAULT_CHAT_MODEL,
): Promise<AiConfig> {
  const [row] = await db.select().from(aiConfig).where(eq(aiConfig.key, 'default'))
  const overrides = (row?.prices ?? {}) as Record<string, ModelPrice>
  return {
    chatModel: row?.chatModel ?? fallbackModel,
    prices: { ...builtInModelPrices, ...overrides },
    priceOverrides: overrides,
    usdRate: Number(row?.usdRate ?? 16_500),
    updatedAt: row?.updatedAt.toISOString() ?? null,
  }
}

export async function saveAiConfig(
  db: Db,
  adminId: string,
  data: { chatModel: string; prices: Record<string, ModelPrice>; usdRate: number },
) {
  const values = {
    chatModel: data.chatModel,
    prices: data.prices,
    usdRate: data.usdRate.toFixed(2),
    updatedAt: new Date(),
    updatedBy: adminId,
  }
  await db
    .insert(aiConfig)
    .values({ key: 'default', ...values })
    .onConflictDoUpdate({ target: aiConfig.key, set: values })
}

/** AI use per tenant this month, most expensive first. For platform admins only. */
export async function aiUsageByTenant(db: Db, now = new Date()) {
  const tenants = await db
    .select({ id: schema.organization.id, name: schema.organization.name })
    .from(schema.organization)
  const rows = []
  for (const t of tenants) {
    const usage = await withTenant(db, t.id, (tx) => tenantAiUsage(tx, now))
    if (usage.questions > 0) rows.push({ tenantId: t.id, name: t.name, ...usage })
  }
  return rows.sort((a, b) => b.costUsd - a.costUsd)
}

/** Deletes idle chats in every tenant. Returns how many. */
export async function purgeAllOldConversations(db: Db, retentionDays: number, today = todayIn()) {
  const before = addDays(today, -retentionDays)
  const tenants = await db.select({ id: schema.organization.id }).from(schema.organization)
  let deleted = 0
  for (const t of tenants) {
    deleted += await withTenant(db, t.id, (tx) => purgeOldConversations(tx, before))
  }
  return deleted
}
