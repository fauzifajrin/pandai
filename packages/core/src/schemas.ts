// Input schemas shared by the API (validation) and the web app (forms).
// Browser-safe: no database imports.
import { z } from 'zod'
import { exceeds, isNegative, isPositive, lineAmount, parseDecimalInput } from './money'

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullish()

/** A non-negative decimal typed as text ("1.250.000", "2,5"). Empty → `empty` when given. */
const decimal = (empty?: string) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    if (value === '' && empty !== undefined) return empty
    const parsed = parseDecimalInput(value)
    if (parsed === null) {
      ctx.addIssue({ code: 'custom', message: value === '' ? 'Wajib diisi' : 'Angka tidak valid' })
      return z.NEVER
    }
    if (isNegative(parsed)) {
      ctx.addIssue({ code: 'custom', message: 'Tidak boleh negatif' })
      return z.NEVER
    }
    return parsed
  })

export const customerInput = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
  phone: optionalText(40),
  email: z
    .union([z.literal(''), z.email('Format email tidak valid')])
    .transform((v) => (v === '' ? null : v))
    .nullish(),
  address: optionalText(500),
  npwp: optionalText(32),
})

export type CustomerInput = z.input<typeof customerInput>
export type CustomerData = z.output<typeof customerInput>

export const taxModes = ['ppn_dpp_nilai_lain', 'ppn', 'none'] as const

export const quoteItemInput = z
  .object({
    description: z.string().trim().min(1, 'Deskripsi wajib diisi').max(500),
    details: optionalText(2000),
    qty: decimal().refine(isPositive, 'Harus lebih dari 0'),
    unit: z.string().trim().min(1, 'Wajib').max(20),
    unitPrice: decimal(),
    discount: decimal('0').default('0'),
  })
  .refine((item) => !isNegative(lineAmount(item)), {
    path: ['discount'],
    message: 'Diskon melebihi jumlah',
  })

export const quoteInput = z
  .object({
    customerId: z.uuid('Pilih customer'),
    attention: optionalText(200),
    subject: z.string().trim().min(1, 'Perihal wajib diisi').max(300),
    issueDate: z.iso.date('Tanggal tidak valid'),
    validUntil: z.iso.date('Tanggal tidak valid'),
    paymentTerms: optionalText(300),
    terms: optionalText(5000),
    notes: optionalText(5000),
    taxMode: z.enum(taxModes),
    items: z.array(quoteItemInput).min(1, 'Minimal satu item').max(200),
  })
  .refine((q) => !exceeds(q.issueDate.replaceAll('-', ''), q.validUntil.replaceAll('-', '')), {
    path: ['validUntil'],
    message: 'Tidak boleh sebelum tanggal penawaran',
  })

export type QuoteInput = z.input<typeof quoteInput>
export type QuoteData = z.output<typeof quoteInput>

export const quoteStatuses = [
  'draft',
  'sent',
  'accepted',
  'rejected',
  'cancelled',
  'superseded',
] as const
export type QuoteStatus = (typeof quoteStatuses)[number]
export const quoteListQuery = z.object({ status: z.enum(quoteStatuses).optional() })

export const quoteActions = ['send', 'accept', 'reject', 'cancel'] as const
export type QuoteAction = (typeof quoteActions)[number]
export const quoteTransitionInput = z.object({ action: z.enum(quoteActions) })
