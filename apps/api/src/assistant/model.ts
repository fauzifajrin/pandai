// Which model answers, built from the platform's `provider:model` setting.
// Any provider the AI SDK supports can be plugged in here; the rest of the
// assistant only sees a LanguageModel and provider options.
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { type AiConfig, getAiConfig } from '@fabrikasi/core'
import { type AiProvider, aiProviderLabel, parseModelSpec } from '@fabrikasi/core/assistant'
import type { LanguageModel } from 'ai'
import { db } from '../db'
import { env } from '../env'

type ProviderOptions = Record<string, Record<string, unknown>>

export interface ChatModel {
  /** `provider:model` as configured. */
  spec: string
  provider: AiProvider
  /** Who processes the data, for the consent text. */
  providerLabel: string
  model: LanguageModel
  providerOptions: ProviderOptions
  config: AiConfig
}

/** Why the assistant can't answer right now, or null when it can. */
export type Unavailable = { reason: 'not_configured' | 'bad_model'; message: string }

const keyFor: Record<AiProvider, () => boolean> = {
  anthropic: () => Boolean(env.ANTHROPIC_API_KEY),
  openai: () => Boolean(env.OPENAI_API_KEY),
  google: () => Boolean(env.GOOGLE_GENERATIVE_AI_API_KEY),
  compatible: () => Boolean(env.AI_COMPATIBLE_BASE_URL),
}

function build(provider: AiProvider, model: string): LanguageModel {
  switch (provider) {
    case 'anthropic':
      return createAnthropic({ apiKey: env.ANTHROPIC_API_KEY })(model)
    case 'openai':
      return createOpenAI({ apiKey: env.OPENAI_API_KEY })(model)
    case 'google':
      return createGoogleGenerativeAI({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY })(model)
    case 'compatible':
      return createOpenAICompatible({
        name: 'compatible',
        baseURL: env.AI_COMPATIBLE_BASE_URL ?? '',
        apiKey: env.AI_COMPATIBLE_API_KEY,
        includeUsage: true,
      })(model)
  }
}

/**
 * Settings per provider. Claude: chat needs little thinking, so effort is low
 * (Opus 5.5 can't turn thinking off; its default effort is medium), and a turn
 * a safety check declines is retried on Anthropic's fallback model instead of
 * failing (Haiku has no server-side fallback).
 */
function optionsFor(provider: AiProvider, model: string): ProviderOptions {
  if (provider === 'anthropic') {
    return {
      anthropic: {
        effort: 'low',
        ...(model.includes('haiku') ? {} : { fallbacks: 'default' }),
      },
    }
  }
  return {}
}

/** Tests answer with a mock model instead of a provider. */
let testModel: ((spec: string) => LanguageModel) | null = null
export function useTestModel(make: ((spec: string) => LanguageModel) | null) {
  testModel = make
}

let cached: { at: number; config: AiConfig } | null = null
/** The platform settings, re-read at most once a minute. */
export async function aiConfig() {
  if (cached && Date.now() - cached.at < 60_000) return cached.config
  const config = await getAiConfig(db, env.AI_CHAT_MODEL)
  cached = { at: Date.now(), config }
  return config
}
/** Called after a platform admin saves the settings. */
export function forgetAiConfig() {
  cached = null
}

/** The chat model, or why there is none. */
export async function chatModel(): Promise<ChatModel | Unavailable> {
  const config = await aiConfig()
  const spec = config.chatModel
  const parsed = parseModelSpec(spec)
  if (!parsed) {
    return { reason: 'bad_model', message: `Model AI "${spec}" tidak dikenali` }
  }
  if (!testModel && !keyFor[parsed.provider]()) {
    return {
      reason: 'not_configured',
      message: 'Asisten AI belum disiapkan di server. Hubungi support Fabrikasi.',
    }
  }
  return {
    spec,
    provider: parsed.provider,
    providerLabel:
      (parsed.provider === 'compatible' && env.AI_COMPATIBLE_LABEL) ||
      aiProviderLabel[parsed.provider],
    model: testModel ? testModel(spec) : build(parsed.provider, parsed.model),
    providerOptions: optionsFor(parsed.provider, parsed.model),
    config,
  }
}

export const isUnavailable = (m: ChatModel | Unavailable): m is Unavailable => 'reason' in m
