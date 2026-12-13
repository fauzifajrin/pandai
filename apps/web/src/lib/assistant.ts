import type { QuoteDraft } from '@fabrikasi/core/assistant'
import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'

/** Whether the assistant can be used in this tenant, and this month's quota. */
export const assistantQuery = queryOptions({
  queryKey: ['assistant'],
  queryFn: async () => (await ok(client.api.assistant.$get())).json(),
  staleTime: 30_000,
})

export const conversationsQuery = queryOptions({
  queryKey: ['assistant', 'conversations'],
  queryFn: async () => (await ok(client.api.assistant.conversations.$get())).json(),
})

export async function loadConversation(id: string) {
  return (await ok(client.api.assistant.conversations[':id'].$get({ param: { id } }))).json()
}

export async function deleteConversation(id: string) {
  await ok(client.api.assistant.conversations[':id'].$delete({ param: { id } }))
}

export async function deleteAllConversations() {
  await ok(client.api.assistant.conversations.$delete())
}

export async function rateAnswer(id: string, messageId: string, value: 'up' | 'down' | null) {
  await ok(
    client.api.assistant.conversations[':id'].messages[':messageId'].feedback.$put({
      param: { id, messageId },
      json: { value },
    }),
  )
}

export async function setAssistantEnabled(enabled: boolean) {
  return (await ok(client.api.assistant.settings.$put({ json: { enabled } }))).json()
}

/** Opens the chat panel from anywhere, optionally asking a question right away. */
export function openAssistant(question?: string) {
  window.dispatchEvent(new CustomEvent('fabrikasi:assistant', { detail: { question } }))
}

// A quote draft travels from the chat to the quote form through local storage, so
// it survives a reload and also opens in a new tab; the URL carries only its id.
// Drafts hold prices, so only the newest few are kept, for a day, and signing out
// clears them.
const draftPrefix = 'fabrikasi:quote-draft:'
const draftKey = (id: string) => `${draftPrefix}${id}`
/** Ids of drafts in the URL: the tool call's id. */
export const draftIdPattern = /^[\w-]{1,100}$/
export const draftMaxAgeMs = 24 * 60 * 60 * 1000
export const draftMaxCount = 10

type StoredDraft = { savedAt: number; draft: QuoteDraft }

function parseStored(raw: string | null): StoredDraft | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<StoredDraft>
    return typeof value.savedAt === 'number' && value.draft ? (value as StoredDraft) : null
  } catch {
    return null
  }
}

/** Drops drafts older than a day and all but the newest `draftMaxCount`. */
export function pruneQuoteDrafts(storage: Storage = localStorage, now = Date.now()) {
  const kept: { key: string; savedAt: number }[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (!key?.startsWith(draftPrefix)) continue
    const stored = parseStored(storage.getItem(key))
    if (stored && now - stored.savedAt <= draftMaxAgeMs) kept.push({ key, savedAt: stored.savedAt })
    else kept.push({ key, savedAt: -1 })
  }
  kept.sort((a, b) => b.savedAt - a.savedAt)
  kept.forEach(({ key, savedAt }, rank) => {
    if (savedAt < 0 || rank >= draftMaxCount) storage.removeItem(key)
  })
}

export function keepQuoteDraft(
  id: string,
  draft: QuoteDraft,
  storage: Storage = localStorage,
  now = Date.now(),
) {
  try {
    storage.setItem(draftKey(id), JSON.stringify({ savedAt: now, draft } satisfies StoredDraft))
    pruneQuoteDrafts(storage, now)
  } catch {
    // Storage full or blocked: the form opens empty and says the draft wasn't found.
  }
}

export function readQuoteDraft(
  id: string,
  storage: Storage = localStorage,
  now = Date.now(),
): QuoteDraft | null {
  try {
    const stored = parseStored(storage.getItem(draftKey(id)))
    return stored && now - stored.savedAt <= draftMaxAgeMs ? stored.draft : null
  } catch {
    return null
  }
}

/** Removes every kept draft, e.g. when signing out on a shared computer. */
export function clearQuoteDrafts(storage: Storage = localStorage) {
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(draftPrefix)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** What each lookup is called while the assistant runs it. */
export const toolLabel: Record<string, string> = {
  ringkasan_usaha: 'ringkasan usaha',
  daftar_invoice: 'invoice',
  piutang_per_pelanggan: 'piutang',
  saldo_kas: 'saldo kas',
  buku_kas: 'buku kas',
  daftar_proyek: 'proyek',
  detail_proyek: 'detail proyek',
  daftar_penawaran: 'penawaran',
  riwayat_harga: 'harga sebelumnya',
  daftar_leads: 'leads',
  daftar_pembelian: 'pembelian',
  stok_material: 'stok',
  daftar_aset: 'aset',
  cari_pelanggan: 'pelanggan',
  cari_vendor: 'vendor',
}

/** The server's message for a failed chat request (it sends JSON with `message`). */
export function chatErrorMessage(error: Error) {
  try {
    const body = JSON.parse(error.message) as { message?: string }
    if (body.message) return body.message
  } catch {
    // Not JSON: a network failure or a stream error.
  }
  // Browsers word a dropped connection differently ("Load failed" on iPhone).
  const m = error.message.toLowerCase()
  if (m.includes('fetch') || m.includes('network') || m === 'load failed') {
    return 'Koneksi terputus. Cek internetmu, lalu coba tanya lagi.'
  }
  return error.message && !error.message.startsWith('{')
    ? error.message
    : 'Asisten sedang tidak bisa dihubungi. Coba lagi sebentar lagi.'
}
