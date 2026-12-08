// Document numbers. Browser-safe.

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

/**
 * Renders a number format. Tokens: {####} running number (width = number of #),
 * {KODE} company code, {YYYY} {YY} {MM} {DD} {ROMAN} from the document date (YYYY-MM-DD).
 * Example: "{####}/QUOTE/{KODE}/{ROMAN}/{YYYY}" → "0012/QUOTE/LPF/XII/2026".
 */
export function formatDocumentNumber(
  format: string,
  { seq, date, code }: { seq: number; date: string; code: string },
) {
  const [yyyy = '', mm = '', dd = ''] = date.split('-')
  return format
    .replace(/\{(#+)\}/g, (_, hashes: string) => String(seq).padStart(hashes.length, '0'))
    .replaceAll('{KODE}', code)
    .replaceAll('{YYYY}', yyyy)
    .replaceAll('{YY}', yyyy.slice(2))
    .replaceAll('{MM}', mm)
    .replaceAll('{DD}', dd)
    .replaceAll('{ROMAN}', ROMAN.at(Number(mm) - 1) ?? mm)
}

/** "0012/QUOTE/LPF/XII/2026 Rev.1" */
export const quoteNumber = (baseNumber: string, revision: number) =>
  revision > 0 ? `${baseNumber} Rev.${revision}` : baseNumber

const legalForms = new Set(['cv', 'pt', 'ud', 'pd', 'fa', 'koperasi'])

/** "CV Logam Prima Fabrikasi" → "LPF". Editable later in settings. */
export function defaultDocumentCode(companyName: string) {
  const words = companyName
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w && !legalForms.has(w.toLowerCase()))
  const code = words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
  return code || 'DOC'
}

/** Today's date (YYYY-MM-DD) in the given time zone. */
export function todayIn(timeZone = 'Asia/Jakarta', now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now)
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const numberResets = ['never', 'yearly', 'monthly'] as const
export type NumberReset = (typeof numberResets)[number]

/** Counter period for a document date: '' (never resets), '2026' or '2026-12'. */
export function counterPeriod(reset: NumberReset, date: string) {
  if (reset === 'yearly') return date.slice(0, 4)
  if (reset === 'monthly') return date.slice(0, 7)
  return ''
}

const knownTokens = new Set(['KODE', 'YYYY', 'YY', 'MM', 'DD', 'ROMAN'])

/**
 * Why a number format can't be used, or null when it can. A format needs exactly
 * one running number, and a reset needs the period in the number, or numbers
 * from different periods would collide.
 */
export function numberFormatProblem(format: string, reset: NumberReset): string | null {
  const tokens = [...format.matchAll(/\{([^}]*)\}/g)].map((m) => m[1] ?? '')
  const unknown = tokens.find((t) => !/^#+$/.test(t) && !knownTokens.has(t))
  if (unknown !== undefined) return `Kode {${unknown}} tidak dikenal`
  if (/[{}]/.test(format.replace(/\{[^}]*\}/g, ''))) return 'Kurung kurawal tidak lengkap'

  const counters = tokens.filter((t) => /^#+$/.test(t))
  if (counters.length !== 1) return 'Format harus berisi satu nomor urut, misalnya {####}'
  if ((counters[0]?.length ?? 0) > 8) return 'Nomor urut maksimal 8 digit'

  const hasYear = tokens.includes('YYYY') || tokens.includes('YY')
  const hasMonth = tokens.includes('MM') || tokens.includes('ROMAN')
  if (reset === 'yearly' && !hasYear) return 'Reset tahunan butuh {YYYY} atau {YY} di format'
  if (reset === 'monthly' && !(hasYear && hasMonth)) {
    return 'Reset bulanan butuh tahun ({YYYY}/{YY}) dan bulan ({MM}/{ROMAN}) di format'
  }
  return null
}
