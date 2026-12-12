// The AI assistant's limits, models and prices. Browser-safe: the chat panel,
// the settings page, the platform admin and the API share it.
import type { Permission } from './permissions'
import type { PlanKey } from './plans'

/** Questions a tenant may ask per calendar month (Jakarta time). A trial counts as Pro. */
export const assistantMonthlyQuota: Record<PlanKey, number> = {
  starter: 100,
  pro: 300,
  bisnis: 1000,
}

/** Questions one member may ask per hour, so one person can't use up the month. */
export const ASSISTANT_HOURLY_LIMIT = 30

/** Days a chat is kept after its last message. */
export const ASSISTANT_RETENTION_DAYS = 90

/** Longest question a member can type. */
export const ASSISTANT_MAX_QUESTION = 2000

export const aiProviders = ['anthropic', 'openai', 'google', 'compatible'] as const
export type AiProvider = (typeof aiProviders)[number]

export const aiProviderLabel: Record<AiProvider, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  google: 'Google (Gemini)',
  compatible: 'Penyedia lain (OpenAI-compatible)',
}

/** The model that answers until a platform admin picks another. */
export const DEFAULT_CHAT_MODEL = 'anthropic:claude-opus-5-5'

/** `provider:model`, e.g. `anthropic:claude-opus-5-5`. Null when malformed. */
export function parseModelSpec(spec: string): { provider: AiProvider; model: string } | null {
  const at = spec.indexOf(':')
  if (at < 0) return null
  const provider = spec.slice(0, at) as AiProvider
  const model = spec.slice(at + 1).trim()
  if (!aiProviders.includes(provider) || !model) return null
  return { provider, model }
}

export const modelSpecPattern = /^(anthropic|openai|google|compatible):[A-Za-z0-9._\-/:@]{1,120}$/

/** US dollars per million tokens. */
export interface ModelPrice {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/**
 * Anthropic list prices (Dec 2026). Cache writes are 1.25× input and cache reads
 * 0.1× input. Platform admins can override these and add other models.
 */
export const builtInModelPrices: Record<string, ModelPrice> = {
  'anthropic:claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'anthropic:claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  // Prompts up to 100K tokens; the assistant stays far below that.
  'anthropic:claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
}

/** Known models first, for the admin's model picker. */
export const suggestedChatModels = Object.keys(builtInModelPrices)

export interface TokenUsage {
  /** Input tokens not read from or written to the cache. */
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

/** What a request cost in US dollars, or null when the model has no price. */
export function usageCostUsd(usage: TokenUsage, price: ModelPrice | undefined) {
  if (!price) return null
  return (
    (usage.inputTokens * price.input +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite +
      usage.outputTokens * price.output) /
    1_000_000
  )
}

/** A chat's title: the first question, on one line. */
export function conversationTitle(question: string) {
  const line = question.replace(/\s+/g, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line || 'Percakapan baru'
}

interface Suggestion {
  /** Pages the question fits, matched by path prefix. */
  paths: string[]
  text: string
  /** Shown only to members who hold one of these. */
  needs?: Permission[]
}

const suggestions: Suggestion[] = [
  { paths: ['/'], text: 'Apa yang perlu aku urus hari ini?' },
  { paths: ['/', '/invoice'], text: 'Siapa saja yang belum bayar?', needs: ['invoices.view'] },
  {
    paths: ['/invoice'],
    text: 'Invoice mana yang sudah lewat jatuh tempo?',
    needs: ['invoices.view'],
  },
  { paths: ['/invoice'], text: 'Cara bikin invoice termin gimana?', needs: ['invoices.edit'] },
  { paths: ['/invoice'], text: 'Cara catat pembayaran dari pelanggan?', needs: ['invoices.edit'] },
  {
    paths: ['/', '/kas'],
    text: 'Uang keluar bulan ini paling banyak buat apa?',
    needs: ['cash.view'],
  },
  { paths: ['/kas'], text: 'Berapa saldo semua akun kas sekarang?', needs: ['cash.view'] },
  { paths: ['/kas'], text: 'Kenapa saldo kas bisa minus?', needs: ['cash.view'] },
  { paths: ['/kas'], text: 'Cara catat biaya proyek?', needs: ['cash.record', 'cash.edit'] },
  {
    paths: ['/proyek'],
    text: 'Proyek mana yang mendekati target selesai?',
    needs: ['projects.view'],
  },
  {
    paths: ['/proyek'],
    text: 'Cara bikin proyek dari penawaran yang diterima?',
    needs: ['projects.edit'],
  },
  { paths: ['/penawaran'], text: 'Penawaran mana yang belum ada kabar?', needs: ['quotes.view'] },
  { paths: ['/penawaran'], text: 'Cara kirim penawaran ke pelanggan?', needs: ['quotes.edit'] },
  { paths: ['/leads'], text: 'Leads mana yang harus di-follow up?', needs: ['leads.view'] },
  { paths: ['/stok'], text: 'Stok apa yang mau habis?', needs: ['stock.view'] },
  {
    paths: ['/pembelian'],
    text: 'PO mana yang belum dibayar ke vendor?',
    needs: ['purchases.view'],
  },
  { paths: ['/aset'], text: 'Alat mana yang sudah waktunya servis?', needs: ['assets.view'] },
  {
    paths: ['/lapangan'],
    text: 'Cara lapor progres proyek dari lapangan?',
    needs: ['projects.progress'],
  },
  { paths: ['/pengaturan'], text: 'Cara undang karyawan ke aplikasi?', needs: ['team.manage'] },
  { paths: ['/estimasi'], text: 'Cara hitung HPP dari template?', needs: ['costing.edit'] },
]

/** Up to four example questions for the page the member is on. */
export function suggestedQuestions(path: string, can: (p: Permission) => boolean) {
  const fits = (s: Suggestion) =>
    s.paths.some((p) => (p === '/' ? path === '/' : path === p || path.startsWith(`${p}/`)))
  const allowed = (s: Suggestion) => !s.needs || s.needs.some(can)
  const here = suggestions.filter((s) => fits(s) && allowed(s))
  const general = suggestions.filter((s) => s.paths.includes('/') && allowed(s))
  return [...new Set([...here, ...general].map((s) => s.text))].slice(0, 4)
}
