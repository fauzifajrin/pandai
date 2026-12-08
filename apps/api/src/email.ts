// Outgoing email through Resend's HTTP API. Without RESEND_API_KEY and
// EMAIL_FROM the message is logged and skipped, so dev and tests need no account.
import { env } from './env'

export interface EmailMessage {
  to: string[]
  cc?: string[]
  subject: string
  text: string
  /** Shown as the sender's name; the address stays EMAIL_FROM's. */
  fromName?: string
  /** Where the customer's reply goes, e.g. the tenant's own inbox. */
  replyTo?: string
  attachments?: { filename: string; content: Uint8Array }[]
}

type Sender = (message: EmailMessage) => Promise<void>

let override: Sender | null = null

/** Tests swap in a sender that records messages instead of calling Resend. */
export function setEmailSender(sender: Sender | null) {
  override = sender
}

const logOnly = () => env.EMAIL_TRANSPORT === 'log'

export const emailEnabled = () =>
  Boolean(override ?? (logOnly() || (env.RESEND_API_KEY && env.EMAIL_FROM)))

/** `"Name" <address>`, with the name quoted so commas or brackets in it stay harmless. */
export function senderAddress(from: string, name?: string) {
  if (!name) return from
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from.trim()
  const quoted = name.replace(/[\r\n]+/g, ' ').replace(/["\\]/g, '\\$&')
  return `"${quoted}" <${address}>`
}

async function log(message: EmailMessage) {
  const files = (message.attachments ?? []).map((a) => `${a.filename} (${a.content.byteLength} B)`)
  console.log(
    `[email] (log) to ${message.to.join(', ')}${message.cc?.length ? ` cc ${message.cc.join(', ')}` : ''}` +
      ` from "${message.fromName ?? ''}" reply-to ${message.replyTo ?? '-'}: "${message.subject}"` +
      (files.length ? ` + ${files.join(', ')}` : ''),
  )
}

async function resend(message: EmailMessage) {
  const from = env.EMAIL_FROM ?? ''
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: senderAddress(from, message.fromName),
      to: message.to,
      ...(message.cc?.length ? { cc: message.cc } : {}),
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      subject: message.subject,
      text: message.text,
      ...(message.attachments?.length
        ? {
            attachments: message.attachments.map((a) => ({
              filename: a.filename,
              content: Buffer.from(a.content).toString('base64'),
            })),
          }
        : {}),
    }),
  })
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`)
}

export async function sendEmail(message: EmailMessage) {
  if (message.to.length === 0) return false
  if (!emailEnabled()) {
    console.log(`[email] skipped, no RESEND_API_KEY/EMAIL_FROM: "${message.subject}"`)
    return false
  }
  await (override ?? (logOnly() ? log : resend))(message)
  return true
}
