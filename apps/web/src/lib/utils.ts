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
