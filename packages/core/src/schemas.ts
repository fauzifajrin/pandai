// Input schemas shared by the API (validation) and the web app (forms).
// Browser-safe: no database imports.
import { z } from 'zod'
import { exceeds, isNegative, isPositive, lineAmount, parseDecimalInput } from './money'
import { numberFormatProblem, numberResets } from './numbering'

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

/** `reset` replaces the token, so the old link stops working. */
export const quoteLinkInput = z.object({ reset: z.boolean().default(false) })

/** A customer's answer through the public link. */
export const quoteDecisionInput = z.object({
  decision: z.enum(['accept', 'reject']),
  /** The revision the customer was looking at; a newer one must be read first. */
  revision: z.number().int().min(0),
  name: z.string().trim().min(2, 'Nama wajib diisi').max(120, 'Maksimal 120 karakter'),
  note: optionalText(1000),
})

export type QuoteDecisionInput = z.input<typeof quoteDecisionInput>
export type QuoteDecision = z.output<typeof quoteDecisionInput>

/** Text that is stored as '' when empty (settings columns are NOT NULL). */
const blankText = (max: number) => z.string().trim().max(max, `Maksimal ${max} karakter`)

const wholeNumber = (min: number, max: number) =>
  z.coerce
    .number({ message: 'Harus angka' })
    .int('Harus bilangan bulat')
    .min(min, `Minimal ${min}`)
    .max(max, `Maksimal ${max}`)

export const companyProfileInput = z.object({
  name: z.string().trim().min(2, 'Nama perusahaan wajib diisi').max(120),
  tagline: blankText(160),
  address: blankText(500),
  email: z.union([z.literal(''), z.email('Format email tidak valid')]),
  website: blankText(120),
  contact: blankText(120),
  bankName: blankText(80),
  bankAccountName: blankText(120),
  bankAccountNumber: blankText(40).regex(/^[0-9 .-]*$/, 'Hanya angka, spasi, titik atau strip'),
  npwp: blankText(32).refine(
    (v) => v === '' || [15, 16].includes(v.replace(/\D/g, '').length),
    'NPWP harus 15 atau 16 digit',
  ),
  pkpNumber: blankText(160),
  signerName: blankText(120),
  signerTitle: blankText(80),
})

export type CompanyProfileInput = z.input<typeof companyProfileInput>
export type CompanyProfile = z.output<typeof companyProfileInput>

export const documentSettingsInput = z
  .object({
    documentCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{1,10}$/, 'Huruf/angka tanpa spasi, maksimal 10'),
    quoteNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    quoteNumberReset: z.enum(numberResets),
    quoteNextNumber: wholeNumber(1, 99_999_999),
    quoteValidityDays: wholeNumber(1, 365),
    quoteTerms: blankText(5000),
    taxMode: z.enum(taxModes),
  })
  .superRefine((s, ctx) => {
    const problem = numberFormatProblem(s.quoteNumberFormat, s.quoteNumberReset)
    if (problem) ctx.addIssue({ code: 'custom', path: ['quoteNumberFormat'], message: problem })
  })

export type DocumentSettingsInput = z.input<typeof documentSettingsInput>
export type DocumentSettings = z.output<typeof documentSettingsInput>
