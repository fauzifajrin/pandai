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
