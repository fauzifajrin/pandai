// Outgoing email through Resend's HTTP API. Without RESEND_API_KEY and
// EMAIL_FROM the message is logged and skipped, so dev and tests need no account.
import { env } from './env'

export const emailEnabled = () => Boolean(env.RESEND_API_KEY && env.EMAIL_FROM)

export async function sendEmail(message: { to: string[]; subject: string; text: string }) {
  if (message.to.length === 0) return false
  if (!emailEnabled()) {
    console.log(`[email] skipped, no RESEND_API_KEY/EMAIL_FROM: "${message.subject}"`)
    return false
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, ...message }),
  })
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`)
  return true
}
