import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { user } from './auth'
import { tenantId, tenantIsolation } from './tenancy'

/**
 * Whether the tenant uses the AI assistant. Off until an owner or admin turns it
 * on and so agrees that questions and the data they need go to the AI provider.
 */
export const assistantSettings = pgTable(
  'assistant_settings',
  {
    tenantId: tenantId().primaryKey(),
    enabled: boolean('enabled').notNull().default(false),
    /** When it was last turned on, and by whom: the tenant's consent. */
    enabledAt: timestamp('enabled_at', { withTimezone: true }),
    enabledBy: text('enabled_by').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  () => [tenantIsolation('assistant_settings')],
)

/** One chat between a member and the assistant. Private to that member. */
export const assistantConversations = pgTable(
  'assistant_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('assistant_conversations_tenant_id_uq').on(t.tenantId, t.id),
    index('assistant_conversations_user_idx').on(t.tenantId, t.userId, t.updatedAt),
    tenantIsolation('assistant_conversations'),
  ],
)

/** A message in a conversation, stored as the chat UI shows it (text and tool parts). */
export const assistantMessages = pgTable(
  'assistant_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    conversationId: uuid('conversation_id').notNull(),
    /** The chat UI's own id for the message. */
    messageId: text('message_id').notNull(),
    role: text('role', { enum: ['user', 'assistant'] }).notNull(),
    parts: jsonb('parts').notNull(),
    /** The member's thumbs up or down on an answer. */
    feedback: text('feedback', { enum: ['up', 'down'] }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'assistant_messages_conversation_fk',
      columns: [t.tenantId, t.conversationId],
      foreignColumns: [assistantConversations.tenantId, assistantConversations.id],
    }).onDelete('cascade'),
    unique('assistant_messages_message_uq').on(t.conversationId, t.messageId),
    index('assistant_messages_conversation_idx').on(t.conversationId, t.createdAt),
    tenantIsolation('assistant_messages'),
  ],
)

/**
 * What each AI request cost, per tenant. A row is written when a question is
 * asked, so it counts towards the quota even if the answer never finishes, and
 * gets its tokens and cost when the answer ends. Kept when chats are deleted.
 */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** What the AI was used for, e.g. `chat`. */
    feature: text('feature').notNull(),
    /** `provider:model`, e.g. `anthropic:claude-opus-5-5`. */
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    /** Model calls in the answer (each tool round trip is one). */
    steps: integer('steps').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    costIdr: numeric('cost_idr', { precision: 14, scale: 2 }).notNull().default('0'),
    /** `pending` until the answer ends; `error` when it failed. */
    status: text('status', { enum: ['pending', 'done', 'error'] })
      .notNull()
      .default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ai_usage_tenant_created_idx').on(t.tenantId, t.createdAt),
    index('ai_usage_user_created_idx').on(t.tenantId, t.userId, t.createdAt),
    tenantIsolation('ai_usage'),
  ],
)

/**
 * Platform-wide AI settings, edited by platform admins: which model answers and
 * what models cost. One row per key (`default`).
 */
export const aiConfig = pgTable('ai_config', {
  key: text('key').primaryKey(),
  /** `provider:model` for the chat assistant. */
  chatModel: text('chat_model').notNull(),
  /** USD per million tokens, per `provider:model`, overriding the built-in prices. */
  prices: jsonb('prices').notNull().default({}),
  /** Rupiah per US dollar, for showing costs in Rupiah. */
  usdRate: numeric('usd_rate', { precision: 10, scale: 2 }).notNull().default('16500'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
})
