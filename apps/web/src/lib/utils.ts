import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))

const legalForms = new Set(['cv', 'pt', 'ud', 'pd', 'fa', 'koperasi'])

/** "CV Logam Prima" → "LP"; "Rudi Hartono" → "RH". */
export function initials(name: string) {
  const words = name.split(/\s+/).filter((w) => w && !legalForms.has(w.toLowerCase()))
  return (
    words
      .slice(0, 2)
      .map((w) => w[0])
      .join('') || name.slice(0, 2)
  ).toUpperCase()
}

/** "0812-3456-7890" or "+62 812…" → "6281234567890". Null for landlines and anything else. */
export function whatsappNumber(phone: string | null | undefined) {
  if (!phone) return null
  let digits = phone.replace(/\D/g, '')
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  else if (digits.startsWith('8')) digits = `62${digits}`
  return /^628\d{7,12}$/.test(digits) ? digits : null
}

/** WhatsApp share link; opens the chat with `phone` when it is a mobile number, else the contact picker. */
export const whatsappUrl = (text: string, phone?: string | null) =>
  `https://wa.me/${whatsappNumber(phone) ?? ''}?text=${encodeURIComponent(text)}`
