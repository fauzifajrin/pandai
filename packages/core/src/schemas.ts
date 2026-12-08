// Input schemas shared by the API (validation) and the web app (forms).
// Browser-safe: no database imports.
import { z } from 'zod'
import {
  exceeds,
  isEqual,
  isNegative,
  isPositive,
  lineAmount,
  parseDecimalInput,
  sumDecimals,
} from './money'
import { numberFormatProblem, numberResets } from './numbering'

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullish()

/** An optional date (YYYY-MM-DD); empty → null. */
const optionalDate = z
  .union([z.literal(''), z.iso.date('Tanggal tidak valid')])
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

/** An uploaded file's id, or null for none. */
const fileId = z.uuid().nullable().default(null)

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
  bankBranch: blankText(80),
  pkpNumber: blankText(160),
  pkpDate: optionalDate,
  signerName: blankText(120),
  signerTitle: blankText(80),
  documentCity: blankText(60),
  logoFileId: fileId,
  signatureFileId: fileId,
  stampFileId: fileId,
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
    projectNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    projectNumberReset: z.enum(numberResets),
    projectNextNumber: wholeNumber(1, 99_999_999),
  })
  .superRefine((s, ctx) => {
    const quote = numberFormatProblem(s.quoteNumberFormat, s.quoteNumberReset)
    if (quote) ctx.addIssue({ code: 'custom', path: ['quoteNumberFormat'], message: quote })
    const project = numberFormatProblem(s.projectNumberFormat, s.projectNumberReset)
    if (project) ctx.addIssue({ code: 'custom', path: ['projectNumberFormat'], message: project })
  })

export type DocumentSettingsInput = z.input<typeof documentSettingsInput>
export type DocumentSettings = z.output<typeof documentSettingsInput>

export const projectStatuses = [
  'preparation',
  'fabrication',
  'delivery',
  'completed',
  'retention',
  'closed',
  'cancelled',
] as const
export type ProjectStatus = (typeof projectStatuses)[number]

/** List tabs: running work, finished (incl. retention), closed or cancelled, everything. */
export const projectViews = ['active', 'done', 'closed', 'all'] as const
export type ProjectView = (typeof projectViews)[number]
export const projectListQuery = z.object({ view: z.enum(projectViews).default('active') })

export const projectTermInput = z.object({
  label: z.string().trim().min(1, 'Nama termin wajib diisi').max(80),
  percent: decimal()
    .refine(isPositive, 'Harus lebih dari 0')
    .refine((v) => !exceeds(v, 100), 'Maksimal 100'),
  note: optionalText(200),
})

export const projectInput = z
  .object({
    /** The accepted quote to start from. Only read when the project is created. */
    quoteId: z.uuid().nullish(),
    name: z.string().trim().min(1, 'Nama proyek wajib diisi').max(300),
    customerId: z.uuid('Pilih pelanggan'),
    location: optionalText(500),
    poNumber: optionalText(100),
    poDate: optionalDate,
    poFileId: fileId,
    startDate: optionalDate,
    targetDate: optionalDate,
    /** Before PPN. */
    contractValue: decimal(),
    taxMode: z.enum(taxModes),
    terms: z.array(projectTermInput).max(12, 'Maksimal 12 termin'),
    notes: optionalText(5000),
  })
  .superRefine((p, ctx) => {
    if (p.startDate && p.targetDate && p.targetDate < p.startDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetDate'],
        message: 'Tidak boleh sebelum tanggal mulai',
      })
    }
    const total = sumDecimals(p.terms.map((t) => t.percent))
    if (p.terms.length > 0 && !isEqual(total, 100)) {
      ctx.addIssue({
        code: 'custom',
        path: ['terms'],
        message: `Total termin harus 100% (sekarang ${total.replace('.', ',')}%)`,
      })
    }
  })

export type ProjectInput = z.input<typeof projectInput>
export type ProjectData = z.output<typeof projectInput>

export const projectStatusInput = z.object({
  status: z.enum(projectStatuses),
  note: optionalText(500),
})
export type ProjectStatusChange = z.output<typeof projectStatusInput>

// ── Kas & biaya ──

export const cashDirections = ['in', 'out'] as const
export type CashDirection = (typeof cashDirections)[number]
export const cashAccountKinds = ['cash', 'bank'] as const
export type CashAccountKind = (typeof cashAccountKinds)[number]
/** What a project cost was spent on: material, upah, subkon, lain-lain. */
export const projectCostTypes = ['material', 'labor', 'subcontract', 'other'] as const
export type ProjectCostType = (typeof projectCostTypes)[number]

/** An optional reference picked from a list; empty → null. */
const optionalId = z
  .union([z.literal(''), z.uuid()])
  .nullish()
  .transform((v) => v || null)

const positiveAmount = decimal().refine(isPositive, 'Harus lebih dari 0')

export const cashAccountInput = z.object({
  name: z.string().trim().min(1, 'Nama akun wajib diisi').max(80),
  kind: z.enum(cashAccountKinds),
  bankName: optionalText(80),
  accountNumber: optionalText(40),
  openingBalance: decimal('0').default('0'),
  archived: z.boolean().default(false),
})
export type CashAccountInput = z.input<typeof cashAccountInput>
export type CashAccountData = z.output<typeof cashAccountInput>

export const cashCategoryInput = z.object({
  direction: z.enum(cashDirections),
  name: z.string().trim().min(1, 'Nama kategori wajib diisi').max(60),
  archived: z.boolean().default(false),
})
export type CashCategoryInput = z.input<typeof cashCategoryInput>
export type CashCategoryData = z.output<typeof cashCategoryInput>

export const cashTransactionInput = z
  .object({
    direction: z.enum(cashDirections),
    accountId: z.uuid('Pilih akun'),
    date: z.iso.date('Tanggal tidak valid'),
    amount: positiveAmount,
    description: z.string().trim().min(1, 'Keterangan wajib diisi').max(300),
    categoryId: z.uuid('Pilih kategori'),
    projectId: optionalId,
    costType: z.enum(projectCostTypes).nullish(),
    receiptFileId: fileId,
  })
  .superRefine((t, ctx) => {
    if (t.direction === 'out' && t.projectId && !t.costType) {
      ctx.addIssue({ code: 'custom', path: ['costType'], message: 'Pilih jenis biaya' })
    }
  })
  // A cost type only means something for money spent on a project.
  .transform((t) => ({
    ...t,
    costType: t.direction === 'out' && t.projectId ? (t.costType ?? null) : null,
  }))
export type CashTransactionInput = z.input<typeof cashTransactionInput>
export type CashTransactionData = z.output<typeof cashTransactionInput>

export const cashTransferInput = z
  .object({
    fromAccountId: z.uuid('Pilih akun asal'),
    toAccountId: z.uuid('Pilih akun tujuan'),
    date: z.iso.date('Tanggal tidak valid'),
    amount: positiveAmount,
    description: optionalText(300),
  })
  .refine((t) => t.fromAccountId !== t.toAccountId, {
    path: ['toAccountId'],
    message: 'Akun tujuan harus berbeda',
  })
export type CashTransferInput = z.input<typeof cashTransferInput>
export type CashTransferData = z.output<typeof cashTransferInput>

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Bulan tidak valid')

export const cashListQuery = z.object({
  account: z.uuid().optional(),
  /** YYYY-MM. Without it: the current month, or all time when filtering by project. */
  month: month.optional(),
  project: z.uuid().optional(),
  category: z.uuid().optional(),
})
export type CashListQuery = z.output<typeof cashListQuery>

export const maxImportRows = 5000

export const cashImportInput = z.object({
  accountId: z.uuid('Pilih akun'),
  fileName: z.string().trim().min(1).max(200),
  /** Sets the account's opening balance, e.g. "Sisa kas 2024" from the old books. */
  openingBalance: decimal().nullish(),
  rows: z
    .array(
      z.object({
        date: z.iso.date(),
        direction: z.enum(cashDirections),
        amount: positiveAmount,
        description: z.string().trim().min(1).max(300),
        /** A category name; unknown or empty → guessed, else "Lain-lain". */
        category: z.string().trim().max(60).nullish(),
      }),
    )
    .min(1, 'Tidak ada transaksi untuk diimpor')
    .max(maxImportRows, `Maksimal ${maxImportRows} baris sekali impor`),
})
export type CashImportInput = z.input<typeof cashImportInput>
export type CashImportData = z.output<typeof cashImportInput>
