import {
  assertQuestionAllowed,
  assistantQuota,
  createConversation,
  DomainError,
  deleteAllConversations,
  deleteConversation,
  finishAiUsage,
  getAssistantSettings,
  getConversation,
  listConversations,
  lockTenantLimit,
  saveMessages,
  setAssistantEnabled,
  setMessageFeedback,
  startAiUsage,
  todayIn,
} from '@fabrikasi/core'
import {
  ASSISTANT_MAX_QUESTION,
  conversationTitle,
  QUOTE_DRAFT_TOOL,
} from '@fabrikasi/core/assistant'
import { schema, withTenant } from '@fabrikasi/db'
import { zValidator } from '@hono/zod-validator'
import {
  consumeStream,
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  isStepCount,
  type LanguageModelUsage,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from 'ai'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { chatModel, isUnavailable } from '../assistant/model'
import { contextInstructions, fixedInstructions } from '../assistant/prompt'
import { assistantTools, memberApi } from '../assistant/tools'
import { db } from '../db'
import { allowed, requirePermission, requireTenant } from '../middleware/tenant'
import type { AppEnv } from '../types'

const idParam = zValidator('param', z.object({ id: z.uuid() }))

const chatInput = z.object({
  /** Empty for a new chat. */
  conversationId: z.uuid().nullish(),
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.literal('user'),
    parts: z
      .array(z.object({ type: z.literal('text'), text: z.string() }))
      .min(1)
      .max(10),
  }),
  /** The page the member had open, e.g. "/kas". */
  path: z
    .string()
    .max(200)
    .regex(/^\/[^\s]*$/)
    .default('/'),
})

/** Messages sent back to the model: the last few turns, as text. */
const HISTORY_MESSAGES = 12

type StoredPart = { type: string; text?: string; state?: string; input?: unknown; output?: unknown }

/** A quote draft the assistant prepared, as text it can read back to change it. */
function draftText(part: StoredPart) {
  if (part.type !== `tool-${QUOTE_DRAFT_TOOL}` || part.state !== 'output-available') return null
  if (!(part.output as { draft?: unknown } | undefined)?.draft) return null
  return `(Draft penawaran yang aku siapkan di jawaban ini, belum disimpan: ${JSON.stringify(part.input)})`
}

/**
 * Earlier turns go back to the model as their text only. Tool results are
 * looked up again when needed (the member's access may have changed), and
 * reasoning is tied to the request that produced it. A prepared quote draft is
 * the exception: the member may ask to change it, so what went into it is kept.
 */
function historyForModel(messages: { id: string; role: 'user' | 'assistant'; parts: unknown[] }[]) {
  return messages
    .slice(-HISTORY_MESSAGES)
    .map((m) => ({
      id: m.id,
      role: m.role,
      parts: (m.parts as StoredPart[])
        .map((p) => (p.type === 'text' ? p.text?.trim() && p.text : draftText(p)))
        .filter((text): text is string => Boolean(text))
        .map((text) => ({ type: 'text' as const, text })),
    }))
    .filter((m) => m.parts.length > 0)
}

/** What the chat panel keeps: everything but reasoning, which it doesn't show. */
const storedParts = (message: UIMessage) => message.parts.filter((p) => p.type !== 'reasoning')

const tokens = (usage: LanguageModelUsage | undefined) => ({
  inputTokens: usage?.inputTokenDetails.noCacheTokens ?? usage?.inputTokens ?? 0,
  outputTokens: usage?.outputTokens ?? 0,
  cacheReadTokens: usage?.inputTokenDetails.cacheReadTokens ?? 0,
  cacheWriteTokens: usage?.inputTokenDetails.cacheWriteTokens ?? 0,
})

const messageIds = createIdGenerator({ prefix: 'msg', size: 16 })

/** The in-app assistant: answers questions about using the app and the tenant's own data. */
export const assistant = new Hono<AppEnv>()
  .use(requireTenant)
  // Whether the assistant can be used here, and this month's quota.
  .get('/', async (c) => {
    const [settings, model, quota] = await Promise.all([
      getAssistantSettings(c.var.tx),
      chatModel(),
      assistantQuota(c.var.tx, c.var.subscription.plan, c.var.user.id),
    ])
    return c.json({
      ...settings,
      available: !isUnavailable(model),
      unavailableMessage: isUnavailable(model) ? model.message : null,
      providerLabel: isUnavailable(model) ? null : model.providerLabel,
      canManage: allowed(c, 'settings.edit'),
      quota,
    })
  })
  // Turning it on is the tenant agreeing that questions and the data they need go to the AI provider.
  .put(
    '/settings',
    requirePermission('settings.edit'),
    zValidator('json', z.object({ enabled: z.boolean() })),
    async (c) => {
      const { enabled } = c.req.valid('json')
      if (enabled) {
        const model = await chatModel()
        if (isUnavailable(model)) throw new DomainError('invalid_state', model.message)
      }
      await setAssistantEnabled(c.var.tx, enabled, c.var.user.id)
      return c.json(await getAssistantSettings(c.var.tx))
    },
  )
  .get('/conversations', async (c) => c.json(await listConversations(c.var.tx, c.var.user.id)))
  .get('/conversations/:id', idParam, async (c) =>
    c.json(await getConversation(c.var.tx, c.var.user.id, c.req.valid('param').id)),
  )
  .delete('/conversations/:id', idParam, async (c) => {
    await deleteConversation(c.var.tx, c.var.user.id, c.req.valid('param').id)
    return c.json({ ok: true as const })
  })
  .delete('/conversations', async (c) => {
    await deleteAllConversations(c.var.tx, c.var.user.id)
    return c.json({ ok: true as const })
  })
  .put(
    '/conversations/:id/messages/:messageId/feedback',
    zValidator('param', z.object({ id: z.uuid(), messageId: z.string().min(1).max(100) })),
    zValidator('json', z.object({ value: z.enum(['up', 'down']).nullable() })),
    async (c) => {
      const { id, messageId } = c.req.valid('param')
      await setMessageFeedback(c.var.tx, c.var.user.id, id, messageId, c.req.valid('json').value)
      return c.json({ ok: true as const })
    },
  )

  // Answers one question, streamed as the chat UI's message stream.
  .post('/chat', zValidator('json', chatInput), async (c) => {
    const input = c.req.valid('json')
    const text = input.message.parts
      .map((p) => p.text)
      .join('\n')
      .trim()
    if (!text) throw new DomainError('invalid_input', 'Tulis pertanyaannya dulu')
    if (text.length > ASSISTANT_MAX_QUESTION) {
      throw new DomainError(
        'invalid_input',
        `Pertanyaannya terlalu panjang (maksimal ${ASSISTANT_MAX_QUESTION} huruf)`,
      )
    }

    const { tx, tenantId, user, roles, subscription } = c.var
    const settings = await getAssistantSettings(tx)
    if (!settings.enabled) {
      throw new DomainError(
        'invalid_state',
        'Asisten AI belum dinyalakan. Owner atau admin bisa menyalakannya di Pengaturan.',
      )
    }
    const model = await chatModel()
    if (isUnavailable(model)) throw new DomainError('invalid_state', model.message)
    // Questions sent at once wait here in turn, so none slips past the quota. The lock
    // lasts until this handler's transaction commits, which is right after the usage
    // row below is written; nothing after it waits on another connection.
    await lockTenantLimit(tx, 'assistant')
    assertQuestionAllowed(await assistantQuota(tx, subscription.plan, user.id))

    const userMessage = {
      id: input.message.id,
      role: 'user' as const,
      parts: [{ type: 'text', text }],
    }
    const conversationId =
      input.conversationId ?? (await createConversation(tx, user.id, conversationTitle(text)))
    const earlier = input.conversationId
      ? (await getConversation(tx, user.id, conversationId)).messages.filter(
          (m) => m.id !== userMessage.id,
        )
      : []
    await saveMessages(tx, user.id, conversationId, [userMessage])
    const usageId = await startAiUsage(tx, { userId: user.id, model: model.spec, feature: 'chat' })
    const [org] = await tx
      .select({ name: schema.organization.name })
      .from(schema.organization)
      .where(eq(schema.organization.id, tenantId))

    // The request's transaction commits when this handler returns; everything the
    // stream does later opens its own, after that commit (a fast answer can end first,
    // before a new chat is visible).
    const actor = { id: user.id, name: user.name }
    const settled = c.get('settled')
    const later = async <T>(fn: Parameters<typeof withTenant<T>>[2]) => {
      await settled
      return withTenant(db, tenantId, fn, actor)
    }

    const messages = await convertToModelMessages(historyForModel([...earlier, userMessage]))
    const result = streamText({
      model: model.model,
      instructions: [
        fixedInstructions,
        contextInstructions({
          companyName: org?.name ?? '',
          userName: user.name,
          roles,
          plan: subscription.plan,
          phase: subscription.phase,
          today: todayIn(),
          path: input.path,
        }),
      ],
      messages,
      tools: assistantTools(memberApi(c.req.raw.headers), roles),
      stopWhen: isStepCount(6),
      maxOutputTokens: 16_000,
      providerOptions: model.providerOptions as never,
      onEnd: async ({ totalUsage, steps }) => {
        await later((t) =>
          finishAiUsage(t, usageId, {
            usage: tokens(totalUsage),
            steps: steps.length,
            model: model.spec,
            price: model.config.prices[model.spec],
            usdRate: model.config.usdRate,
          }),
        )
      },
      onError: async ({ error }) => {
        console.error('[assistant]', error)
        await later((t) =>
          finishAiUsage(t, usageId, {
            usage: tokens(undefined),
            steps: 0,
            model: model.spec,
            price: undefined,
            usdRate: model.config.usdRate,
            failed: true,
          }),
        ).catch(() => {})
      },
    })
    // Keep answering (and so record the cost) even if the member closes the panel.
    void result.consumeStream()

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        originalMessages: [...earlier, userMessage] as UIMessage[],
        generateMessageId: messageIds,
        messageMetadata: ({ part }) => (part.type === 'start' ? { conversationId } : undefined),
        onError: () => 'Maaf, asisten sedang bermasalah. Coba lagi sebentar lagi ya.',
        onEnd: async ({ responseMessage }) => {
          const parts = storedParts(responseMessage)
          if (parts.length === 0) return
          await later((t) =>
            saveMessages(t, user.id, conversationId, [
              { id: responseMessage.id, role: 'assistant', parts },
            ]),
          )
        },
      }),
      consumeSseStream: consumeStream,
    })
  })
