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

// A quote draft travels from the chat to the quote form through the tab's session
// storage, so it survives a reload of the form; the URL carries only its id.
const draftKey = (id: string) => `fabrikasi:quote-draft:${id}`
/** Ids of drafts in the URL: the tool call's id. */
export const draftIdPattern = /^[\w-]{1,100}$/

export function keepQuoteDraft(id: string, draft: QuoteDraft) {
  try {
    sessionStorage.setItem(draftKey(id), JSON.stringify(draft))
  } catch {
    // Storage full or blocked: the form opens empty.
  }
}

export function readQuoteDraft(id: string): QuoteDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(id))
    return raw ? (JSON.parse(raw) as QuoteDraft) : null
  } catch {
    return null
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
