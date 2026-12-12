// Input schemas shared by the API (validation) and the web app (forms).
// Browser-safe: no database imports.
import { z } from 'zod'
import { assetCategories, assetMeterUnits, assetStatuses } from './asset-meta'
import { coretaxItemKinds, customerTaxIdKinds, vatCollectors } from './coretax'
import {
  costSections,
  jobKinds,
  lineBases,
  materialCategories,
  materialForms,
  priceBases,
  rateBases,
  rateSections,
} from './costing'
import { constructionQualifications, invoiceKinds, withholdingKinds } from './invoicing'
import { accountCodePattern, ledgerKeys } from './ledger'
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
import { isPeriodKey } from './periods'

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

const optionalEmail = z
  .union([z.literal(''), z.email('Format email tidak valid')])
  .transform((v) => (v === '' ? null : v))
  .nullish()

export const customerInput = z
  .object({
    name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
    contactName: optionalText(200),
    phone: optionalText(40),
    email: optionalEmail,
    address: optionalText(500),
    npwp: optionalText(32),
    pkp: z.boolean().default(false),
    /** What `npwp` holds, for the buyer on a faktur pajak. */
    taxIdKind: z.enum(customerTaxIdKinds).default('npwp'),
    nitku: optionalText(32).refine(
      (v) => !v || [6, 22].includes(v.replace(/\D/g, '').length),
      'NITKU harus 6 atau 22 digit',
    ),
    vatCollector: z.enum(vatCollectors).nullable().default(null),
  })
  .refine((c) => !c.pkp || !!c.npwp, {
    path: ['npwp'],
    message: 'NPWP wajib untuk pelanggan PKP',
  })
  .refine(
    (c) => !c.npwp || c.taxIdKind !== 'npwp' || [15, 16].includes(c.npwp.replace(/\D/g, '').length),
    { path: ['npwp'], message: 'NPWP harus 15 atau 16 digit' },
  )
  .refine((c) => !c.npwp || c.taxIdKind !== 'nik' || c.npwp.replace(/\D/g, '').length === 16, {
    path: ['npwp'],
    message: 'NIK harus 16 digit',
  })

export type CustomerInput = z.input<typeof customerInput>
export type CustomerData = z.output<typeof customerInput>

export const vendorInput = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
  supplies: optionalText(200),
  contactName: optionalText(200),
  phone: optionalText(40),
  email: optionalEmail,
  address: optionalText(500),
  npwp: optionalText(32),
  bankName: optionalText(80),
  bankAccount: optionalText(40),
  bankHolder: optionalText(120),
  notes: optionalText(1000),
  active: z.boolean().default(true),
})
export type VendorInput = z.input<typeof vendorInput>
export type VendorData = z.output<typeof vendorInput>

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

/** Words to look for in earlier quote lines, e.g. "pagar hollow". */
export const quoteItemHistoryQuery = z.object({ q: z.string().trim().min(1).max(100) })

export const quoteActions = ['send', 'accept', 'reject', 'cancel'] as const
export type QuoteAction = (typeof quoteActions)[number]
export const quoteTransitionInput = z.object({ action: z.enum(quoteActions) })

/** `reset` replaces the token, so the old link stops working. */
export const quoteLinkInput = z.object({ reset: z.boolean().default(false) })

const recipients = (max: number) =>
  z
    .array(z.email('Alamat email tidak valid').max(254))
    .max(max, `Maksimal ${max} alamat`)
    .refine((list) => new Set(list.map((e) => e.toLowerCase())).size === list.length, {
      message: 'Ada alamat yang dobel',
    })

/** A quote emailed to the customer: the message carries the link, the PDF rides along. */
export const quoteEmailInput = z.object({
  to: recipients(5).min(1, 'Isi alamat email pelanggan'),
  cc: recipients(5).default([]),
  // One line: a newline in a subject would start a new mail header.
  subject: z
    .string()
    .trim()
    .min(1, 'Subjek wajib diisi')
    .max(200, 'Maksimal 200 karakter')
    .transform((s) => s.replace(/\s+/g, ' ')),
  message: z.string().trim().min(1, 'Pesan wajib diisi').max(5000, 'Maksimal 5000 karakter'),
  attachPdf: z.boolean().default(true),
})

export type QuoteEmailInput = z.input<typeof quoteEmailInput>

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

const npwpText = blankText(32).refine(
  (v) => v === '' || [15, 16].includes(v.replace(/\D/g, '').length),
  'NPWP harus 15 atau 16 digit',
)

export const taxStatuses = ['pkp', 'non_pkp'] as const

/** Onboarding step 2: who the business is and whether it charges PPN. */
export const businessProfileInput = z
  .object({
    name: z.string().trim().min(2, 'Nama usaha wajib diisi').max(120),
    mainJobKind: z.enum(jobKinds, 'Pilih jenis pekerjaan'),
    taxStatus: z.enum(taxStatuses, 'Pilih status pajak'),
    npwp: npwpText,
  })
  .refine((d) => d.taxStatus !== 'pkp' || d.npwp !== '', {
    path: ['npwp'],
    message: 'NPWP wajib untuk usaha PKP',
  })
export type BusinessProfileInput = z.input<typeof businessProfileInput>
export type BusinessProfile = z.output<typeof businessProfileInput>

/** Onboarding step 3: what goes on the letterhead and the payment details. */
export const brandingInput = z.object({
  logoFileId: z.uuid().nullable(),
  bankName: z.string().trim().min(1, 'Isi nama bank').max(80),
  bankAccountNumber: z
    .string()
    .trim()
    .min(1, 'Isi nomor rekening')
    .max(40)
    .regex(/^[0-9 .-]*$/, 'Hanya angka, spasi, titik atau strip'),
  bankAccountName: z.string().trim().min(1, 'Isi nama pemilik rekening').max(120),
})
export type BrandingInput = z.input<typeof brandingInput>
export type Branding = z.output<typeof brandingInput>

/** Wording of the "Klasik" quote when the tenant leaves its own blank. */
export const quoteTextDefaults = {
  opening:
    'Sesuai dengan permintaan penawaran harga yang diajukan, dengan ini kami berikan penawaran harga sebagai berikut :',
  closing:
    'Demikian penawaran harga kami, kami tunggu kabar baik ordernya, terima kasih atas perhatian dan kerjasamanya.',
}

/** PDF templates: Klasik is the IJT app's layout, Simple the same layout with thin lines. */
export const documentTemplates = ['klasik', 'simple'] as const
export type DocumentTemplate = (typeof documentTemplates)[number]

/** Labels on the Simple template; Klasik keeps its own mix. */
export const documentLanguages = ['en', 'id'] as const
export type DocumentLanguage = (typeof documentLanguages)[number]

/** The Simple quote's wording in English when the tenant leaves its own blank. */
export const quoteTextDefaultsEn = {
  opening: 'Further to your request, we are pleased to submit our quotation as follows:',
  closing:
    'We hope this quotation meets your requirements and look forward to your order. Thank you for your attention and cooperation.',
}

/** The opening and closing a quote prints when the tenant leaves its own blank. */
export const quoteTextFor = (template: DocumentTemplate, language: DocumentLanguage) =>
  template === 'simple' && language === 'en' ? quoteTextDefaultsEn : quoteTextDefaults

const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Kode warna seperti #111827')
  .transform((v) => v.toLowerCase())

/** A sample quote or invoice in a template, before the choice is saved. */
/** Documents the template preview in Pengaturan → Dokumen can show. */
/** How many months the dashboard's trends cover. */
export const dashboardPeriods = ['6', '12'] as const
export const dashboardTrendQuery = z.object({
  months: z.enum(dashboardPeriods).default('12').transform(Number),
})

export const previewDocuments = [
  'quote',
  'invoice',
  'receipt',
  'delivery',
  'bast',
  'purchase',
] as const
export type PreviewDocument = (typeof previewDocuments)[number]

export const documentPreviewQuery = z.object({
  doc: z.enum(previewDocuments),
  template: z.enum(documentTemplates),
  color: hexColor,
  language: z.enum(documentLanguages),
})
export type DocumentPreviewQuery = z.output<typeof documentPreviewQuery>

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
    quoteOpening: blankText(1000),
    quoteClosing: blankText(1000),
    taxMode: z.enum(taxModes),
    projectNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    projectNumberReset: z.enum(numberResets),
    projectNextNumber: wholeNumber(1, 99_999_999),
    invoiceNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    invoiceNumberReset: z.enum(numberResets),
    invoiceNextNumber: wholeNumber(1, 99_999_999),
    invoiceDueDays: wholeNumber(0, 365),
    receiptNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    receiptNumberReset: z.enum(numberResets),
    receiptNextNumber: wholeNumber(1, 99_999_999),
    deliveryNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    deliveryNumberReset: z.enum(numberResets),
    deliveryNextNumber: wholeNumber(1, 99_999_999),
    bastNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    bastNumberReset: z.enum(numberResets),
    bastNextNumber: wholeNumber(1, 99_999_999),
    purchaseNumberFormat: z.string().trim().min(1, 'Format wajib diisi').max(60),
    purchaseNumberReset: z.enum(numberResets),
    purchaseNextNumber: wholeNumber(1, 99_999_999),
    purchaseTerms: blankText(3000),
    constructionQualification: z
      .union([z.literal(''), z.enum(constructionQualifications)])
      .nullish()
      .transform((v) => v || null),
    documentTemplate: z.enum(documentTemplates).default('klasik'),
    documentColor: hexColor.default('#111827'),
    documentLanguage: z.enum(documentLanguages).default('en'),
  })
  .superRefine((s, ctx) => {
    const formats = [
      ['quoteNumberFormat', s.quoteNumberFormat, s.quoteNumberReset],
      ['projectNumberFormat', s.projectNumberFormat, s.projectNumberReset],
      ['invoiceNumberFormat', s.invoiceNumberFormat, s.invoiceNumberReset],
      ['receiptNumberFormat', s.receiptNumberFormat, s.receiptNumberReset],
      ['deliveryNumberFormat', s.deliveryNumberFormat, s.deliveryNumberReset],
      ['bastNumberFormat', s.bastNumberFormat, s.bastNumberReset],
      ['purchaseNumberFormat', s.purchaseNumberFormat, s.purchaseNumberReset],
    ] as const
    for (const [path, format, reset] of formats) {
      const problem = numberFormatProblem(format, reset)
      if (problem) ctx.addIssue({ code: 'custom', path: [path], message: problem })
    }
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
  /** Set for a termin that already exists, so its invoices stay linked to it. */
  id: z.uuid().nullish(),
  label: z.string().trim().min(1, 'Nama termin wajib diisi').max(80),
  percent: decimal()
    .refine(isPositive, 'Harus lebih dari 0')
    .refine((v) => !exceeds(v, 100), 'Maksimal 100'),
  note: optionalText(200),
  /** Billed only with a signed BAST attached. */
  requiresBast: z.boolean().default(false),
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
    /** Held back from each termin invoice. */
    retentionPercent: decimal('0')
      .refine((v) => !exceeds(v, 20), 'Maksimal 20%')
      .default('0'),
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
    vendorId: optionalId,
  })
  .superRefine((t, ctx) => {
    if (t.direction === 'out' && t.projectId && !t.costType) {
      ctx.addIssue({ code: 'custom', path: ['costType'], message: 'Pilih jenis biaya' })
    }
  })
  // A cost type only means something for money spent on a project; a vendor, for money out.
  .transform((t) => ({
    ...t,
    costType: t.direction === 'out' && t.projectId ? (t.costType ?? null) : null,
    vendorId: t.direction === 'out' ? (t.vendorId ?? null) : null,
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
  /** YYYY-MM. Without it: the current month, or all time when filtering by project or vendor. */
  month: month.optional(),
  /** A month, quarter ("2026-Q1") or year ("2026"); wins over `month`. */
  period: z.string().refine(isPeriodKey, 'Periode tidak dikenal').optional(),
  project: z.uuid().optional(),
  category: z.uuid().optional(),
  vendor: z.uuid().optional(),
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

// ── Invoice ──

export const invoiceInput = z
  .object({
    kind: z.enum(invoiceKinds),
    customerId: z.uuid('Pilih pelanggan'),
    projectId: optionalId,
    termId: optionalId,
    quoteId: optionalId,
    /** A signed BAST of the same project, sent along with the invoice. */
    bastId: optionalId,
    attention: optionalText(200),
    subject: z.string().trim().min(1, 'Perihal wajib diisi').max(300),
    issueDate: z.iso.date('Tanggal tidak valid'),
    dueDate: z.iso.date('Tanggal tidak valid'),
    notes: optionalText(2000),
    taxMode: z.enum(taxModes),
    retentionPercent: decimal('0')
      .refine((v) => !exceeds(v, 20), 'Maksimal 20%')
      .default('0'),
    items: z.array(quoteItemInput).min(1, 'Minimal satu item').max(200),
  })
  .superRefine((inv, ctx) => {
    if (inv.dueDate < inv.issueDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['dueDate'],
        message: 'Tidak boleh sebelum tanggal invoice',
      })
    }
    if (inv.kind === 'term' && !inv.termId) {
      ctx.addIssue({ code: 'custom', path: ['termId'], message: 'Pilih termin' })
    }
    if (inv.kind === 'retention' && !inv.projectId) {
      ctx.addIssue({ code: 'custom', path: ['projectId'], message: 'Pilih proyek' })
    }
  })
export type InvoiceInput = z.input<typeof invoiceInput>
export type InvoiceData = z.output<typeof invoiceInput>

export const invoiceViews = ['open', 'overdue', 'draft', 'paid', 'cancelled', 'all'] as const
export type InvoiceView = (typeof invoiceViews)[number]
export const invoiceListQuery = z.object({
  view: z.enum(invoiceViews).default('all'),
  project: z.uuid().optional(),
  customer: z.uuid().optional(),
})
export type InvoiceListQuery = z.output<typeof invoiceListQuery>

export const invoiceDefaultsQuery = z.object({
  term: z.uuid().optional(),
  quote: z.uuid().optional(),
  /** A project id: bill the retention held back on its termin invoices. */
  retention: z.uuid().optional(),
})

export const invoiceStatusInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('send') }),
  z.object({ action: z.literal('cancel'), reason: optionalText(500) }),
])
export type InvoiceStatusChange = z.output<typeof invoiceStatusInput>

/** Masa pajak, e.g. "2026-11". */
export const taxMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Bulan tidak valid')

/** How the company appears on faktur pajak. */
export const coretaxSettingsInput = z.object({
  nitku: blankText(32).refine(
    (v) => v === '' || [6, 22].includes(v.replace(/\D/g, '').length),
    'NITKU harus 6 atau 22 digit',
  ),
  itemKind: z.enum(coretaxItemKinds),
})
export type CoretaxSettings = z.output<typeof coretaxSettingsInput>

export const coretaxExportInput = z.object({
  ids: z.array(z.uuid()).min(1, 'Pilih invoice').max(1000, 'Paling banyak 1.000 faktur per file'),
})

/** Nomor faktur pajak from Coretax, typed in after the faktur is approved. */
export const taxInvoiceInput = z.object({
  taxInvoiceNumber: optionalText(40),
  taxInvoiceDate: optionalDate,
})
export type TaxInvoiceData = z.output<typeof taxInvoiceInput>

export const invoicePaymentInput = z
  .object({
    date: z.iso.date('Tanggal tidak valid'),
    accountId: z.uuid('Pilih akun'),
    /** Money that reached the account. */
    amount: positiveAmount,
    withholdingKind: z.enum(withholdingKinds).default('none'),
    withholdingRate: decimal('0')
      .refine((v) => !exceeds(v, 100), 'Maksimal 100')
      .default('0'),
    withholdingBase: decimal('0').default('0'),
    withholdingAmount: decimal('0').default('0'),
    withholdingSlipFileId: fileId,
    reference: optionalText(100),
    notes: optionalText(500),
  })
  .superRefine((p, ctx) => {
    if (p.withholdingKind !== 'none' && !isPositive(p.withholdingAmount)) {
      ctx.addIssue({
        code: 'custom',
        path: ['withholdingAmount'],
        message: 'Isi PPh yang dipotong',
      })
    }
  })
  .transform((p) =>
    p.withholdingKind === 'none'
      ? {
          ...p,
          withholdingRate: '0',
          withholdingBase: '0',
          withholdingAmount: '0',
          withholdingSlipFileId: null,
        }
      : p,
  )
export type InvoicePaymentInput = z.input<typeof invoicePaymentInput>
export type InvoicePaymentData = z.output<typeof invoicePaymentInput>

// ── Surat jalan & BAST ──

export const deliveryItemInput = z.object({
  /** Set when the line comes from the project's quote, so partial deliveries add up. */
  quoteItemId: optionalId,
  description: z.string().trim().min(1, 'Uraian wajib diisi').max(500),
  qty: decimal().refine(isPositive, 'Harus lebih dari 0'),
  unit: z.string().trim().min(1, 'Wajib').max(20),
  notes: optionalText(300),
})

export const deliveryOrderInput = z.object({
  projectId: z.uuid('Pilih proyek'),
  date: z.iso.date('Tanggal tidak valid'),
  shipTo: z.string().trim().min(1, 'Alamat kirim wajib diisi').max(500),
  recipientName: optionalText(120),
  recipientPhone: optionalText(40),
  vehicle: optionalText(120),
  driverName: optionalText(120),
  notes: optionalText(1000),
  items: z.array(deliveryItemInput).min(1, 'Minimal satu barang').max(200),
})
export type DeliveryOrderInput = z.input<typeof deliveryOrderInput>
export type DeliveryOrderData = z.output<typeof deliveryOrderInput>

export const deliveryStatusInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('send') }),
  z.object({
    action: z.literal('deliver'),
    receivedBy: z.string().trim().min(1, 'Nama penerima wajib diisi').max(120),
    receivedDate: z.iso.date('Tanggal tidak valid'),
    signedFileId: fileId,
  }),
  z.object({ action: z.literal('cancel'), reason: optionalText(500) }),
])
export type DeliveryStatusChange = z.output<typeof deliveryStatusInput>

export const handoverListQuery = z.object({ project: z.uuid().optional() })

export const deliveryDefaultsQuery = z.object({ project: z.uuid() })

export const bastInput = z.object({
  projectId: z.uuid('Pilih proyek'),
  date: z.iso.date('Tanggal tidak valid'),
  scopeOfWork: z.string().trim().min(1, 'Pekerjaan wajib diisi').max(300),
  reference: optionalText(100),
  progress: wholeNumber(1, 100),
  location: z.string().trim().min(1, 'Kota wajib diisi').max(60),
  party1Name: z.string().trim().min(1, 'Nama wajib diisi').max(120),
  party1Title: optionalText(120),
  party1Company: z.string().trim().min(1, 'Perusahaan wajib diisi').max(200),
  party1Address: z.string().trim().min(1, 'Alamat wajib diisi').max(500),
  party2Name: z.string().trim().min(1, 'Nama wajib diisi').max(120),
  party2Title: optionalText(120),
  party2Company: z.string().trim().min(1, 'Perusahaan wajib diisi').max(200),
  party2Address: z.string().trim().min(1, 'Alamat wajib diisi').max(500),
  notes: optionalText(1000),
})
export type BastInput = z.input<typeof bastInput>
export type BastData = z.output<typeof bastInput>

export const bastStatusInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sign'), signedFileId: fileId }),
  z.object({ action: z.literal('cancel'), reason: optionalText(500) }),
])
export type BastStatusChange = z.output<typeof bastStatusInput>

// ── HPP estimates ──

/** An optional size or weight, more than 0 when given; empty → null. */
const optionalMeasure = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value, ctx) => {
    if (value === null || value === undefined || value === '') return null
    const parsed = parseDecimalInput(value)
    if (parsed === null || !isPositive(parsed)) {
      ctx.addIssue({ code: 'custom', message: 'Harus angka lebih dari 0' })
      return z.NEVER
    }
    return parsed
  })

const percentInput = (max: number) =>
  decimal('0')
    .refine((v) => !exceeds(v, max), `Maksimal ${max}%`)
    .default('0')

export const materialInput = z
  .object({
    category: z.enum(materialCategories),
    name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
    spec: optionalText(100),
    form: z.enum(materialForms),
    weightPerUnit: optionalMeasure,
    stockLength: optionalMeasure,
    sheetWidth: optionalMeasure,
    sheetLength: optionalMeasure,
    unit: z.string().trim().min(1, 'Satuan wajib diisi').max(20),
    priceBasis: z.enum(priceBases),
    price: decimal('0'),
    active: z.boolean().default(true),
  })
  .superRefine((m, ctx) => {
    const need = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message })
    if (m.form !== 'unit' && !m.weightPerUnit) need('weightPerUnit', 'Isi berat')
    if (m.form === 'length' && !m.stockLength) need('stockLength', 'Isi panjang batang')
    if (m.form === 'sheet' && !m.sheetWidth) need('sheetWidth', 'Isi lebar lembar')
    if (m.form === 'sheet' && !m.sheetLength) need('sheetLength', 'Isi panjang lembar')
    if (m.form === 'unit' && m.priceBasis !== 'unit') {
      need('priceBasis', 'Item satuan dihargai per satuan')
    }
    if (m.form !== 'unit' && m.priceBasis === 'unit') {
      need('priceBasis', 'Pilih per kg atau per batang/lembar')
    }
  })
  .transform((m) => ({
    ...m,
    stockLength: m.form === 'length' ? m.stockLength : null,
    sheetWidth: m.form === 'sheet' ? m.sheetWidth : null,
    sheetLength: m.form === 'sheet' ? m.sheetLength : null,
  }))
export type MaterialInput = z.input<typeof materialInput>
export type MaterialData = z.output<typeof materialInput>

export const materialPricesInput = z.object({
  prices: z
    .array(z.object({ id: z.uuid(), price: decimal() }))
    .min(1)
    .max(1000),
})
export type MaterialPricesData = z.output<typeof materialPricesInput>

export const serviceRateInput = z
  .object({
    section: z.enum(rateSections),
    name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
    basis: z.enum(rateBases),
    unit: z.string().trim().min(1, 'Satuan wajib diisi').max(20),
    price: decimal('0'),
    notes: optionalText(500),
    active: z.boolean().default(true),
  })
  // A rate per kg is always counted in kg of the job's total weight.
  .transform((r) => ({ ...r, unit: r.basis === 'per_kg' ? 'kg' : r.unit }))
export type ServiceRateInput = z.input<typeof serviceRateInput>
export type ServiceRateData = z.output<typeof serviceRateInput>

export const serviceRatePricesInput = materialPricesInput

export const estimateLineInput = z
  .object({
    section: z.enum(costSections),
    materialId: optionalId,
    description: z.string().trim().min(1, 'Deskripsi wajib diisi').max(300),
    basis: z.enum(lineBases),
    length: optionalMeasure,
    width: optionalMeasure,
    qty: decimal(),
    unit: z.string().trim().min(1, 'Wajib').max(20),
    unitPrice: decimal('0').default('0'),
    wastePercent: percentInput(100),
  })
  .superRefine((l, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message })
    // A per-kg line takes the total weight, so its qty isn't used.
    if (l.basis !== 'per_kg' && !isPositive(l.qty)) issue('qty', 'Harus lebih dari 0')
    if (l.basis === 'percent' && exceeds(l.qty, 100)) issue('qty', 'Maksimal 100%')
    if ((l.basis === 'kg' || l.basis === 'stock') && !l.materialId) {
      issue('materialId', 'Pilih material dari katalog')
    }
    if (l.section === 'material' && (l.basis === 'percent' || l.basis === 'per_kg')) {
      issue('basis', 'Baris material dihitung per kg, batang/lembar, atau satuan')
    }
  })
export type EstimateLineInput = z.input<typeof estimateLineInput>
export type EstimateLineData = z.output<typeof estimateLineInput>

const estimateHeader = {
  name: z.string().trim().min(1, 'Nama pekerjaan wajib diisi').max(200),
  kind: z.enum(jobKinds),
  customerId: optionalId,
}

const costSettingsInput = {
  overheadPercent: percentInput(100),
  /** Profit on top of HPP. */
  markupPercent: percentInput(1000),
  roundingStep: wholeNumber(0, 10_000_000),
}

export const estimateCreateInput = z.object({ ...estimateHeader, templateId: optionalId })
export type EstimateCreateInput = z.input<typeof estimateCreateInput>
export type EstimateCreateData = z.output<typeof estimateCreateInput>

/** Saves the header and the working (latest) version. */
export const estimateInput = z.object({
  ...estimateHeader,
  ...costSettingsInput,
  notes: optionalText(2000),
  lines: z.array(estimateLineInput).max(300, 'Maksimal 300 baris'),
})
export type EstimateInput = z.input<typeof estimateInput>
export type EstimateData = z.output<typeof estimateInput>

export const estimateListQuery = z.object({ kind: z.enum(jobKinds).optional() })

// ── Audit log ──

export const auditQuery = z.object({
  entity: z.string().max(60).optional(),
  entityId: z.string().max(80).optional(),
  actor: z.string().max(80).optional(),
  before: z
    .string()
    .max(120)
    .regex(/^[^|]+\|[0-9a-f-]{36}$/)
    .optional(),
})
export type AuditQuery = z.infer<typeof auditQuery>

export const estimateVersionQuery = z.object({ version: z.coerce.number().int().min(1).optional() })

/** Starts a new version from `fromVersion`, or from the latest. */
export const estimateNewVersionInput = z.object({ fromVersion: z.number().int().min(1).optional() })

/** The quote gets one lump-sum line at the selling price; HPP stays in the app. */
export const estimateQuoteInput = z.object({
  customerId: optionalId,
  description: optionalText(500),
})
export type EstimateQuoteInput = z.input<typeof estimateQuoteInput>

export const estimateTemplateInput = z.object({
  name: z.string().trim().min(1, 'Nama template wajib diisi').max(200),
  kind: z.enum(jobKinds),
})
export type EstimateTemplateInput = z.input<typeof estimateTemplateInput>

/** Saves an estimate's version as a template. */
export const estimateTemplateFromInput = estimateTemplateInput.extend({
  version: z.number().int().min(1).optional(),
})

export const leadSources = ['whatsapp', 'website', 'phone', 'referral', 'walk_in', 'other'] as const
export type LeadSource = (typeof leadSources)[number]
export const leadStages = ['new', 'contacted', 'survey', 'quoted', 'won', 'lost'] as const
export type LeadStage = (typeof leadStages)[number]

export const leadInput = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
  company: optionalText(200),
  phone: optionalText(40),
  email: optionalEmail,
  location: optionalText(300),
  jobType: optionalText(300),
  quantity: optionalText(300),
  description: optionalText(4000),
  estimatedValue: z
    .union([decimal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  source: z.enum(leadSources).default('whatsapp'),
  followUpOn: optionalDate,
  assignedTo: optionalText(64),
})
export type LeadInput = z.input<typeof leadInput>
export type LeadData = z.output<typeof leadInput>

export const leadStageInput = z
  .object({
    stage: z.enum(leadStages),
    note: optionalText(1000),
  })
  .refine((v) => v.stage !== 'lost' || !!v.note, {
    message: 'Tulis alasan kalah, supaya bisa dievaluasi',
    path: ['note'],
  })
export type LeadStageInput = z.input<typeof leadStageInput>

export const leadNoteInput = z.object({
  body: z.string().trim().min(1, 'Catatan kosong').max(2000),
  /** Optionally set the next follow-up date in the same step. */
  followUpOn: optionalDate,
})
export type LeadNoteInput = z.input<typeof leadNoteInput>

export const leadListQuery = z.object({
  view: z.enum(['open', 'closed', 'all']).default('open'),
})

export const leadFileInput = z.object({ fileId: z.uuid() })

export const purchaseBases = ['unit', 'kg'] as const
export type PurchaseBasis = (typeof purchaseBases)[number]
export const purchaseStatuses = ['draft', 'ordered', 'partial', 'received', 'cancelled'] as const
export type PurchaseStatus = (typeof purchaseStatuses)[number]

export const purchaseItemInput = z
  .object({
    materialId: optionalId,
    description: z.string().trim().min(1, 'Uraian wajib diisi').max(500),
    basis: z.enum(purchaseBases).default('unit'),
    qty: decimal().refine(isPositive, 'Harus lebih dari 0'),
    unit: z.string().trim().min(1, 'Wajib').max(20),
    weightPerUnit: z
      .union([decimal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    unitPrice: decimal(),
  })
  .superRefine((item, ctx) => {
    if (item.basis === 'kg' && !(item.weightPerUnit && isPositive(item.weightPerUnit))) {
      ctx.addIssue({ code: 'custom', path: ['weightPerUnit'], message: 'Isi berat per satuan' })
    }
  })
  .transform((item) => ({
    ...item,
    weightPerUnit: item.weightPerUnit && isPositive(item.weightPerUnit) ? item.weightPerUnit : null,
  }))

export const purchaseInput = z.object({
  vendorId: z.uuid('Pilih vendor'),
  projectId: optionalId,
  issueDate: z.iso.date('Tanggal tidak valid'),
  expectedDate: optionalDate,
  taxRate: decimal('0').refine((v) => !exceeds(v, '100'), 'Maksimal 100'),
  terms: optionalText(3000),
  notes: optionalText(2000),
  items: z.array(purchaseItemInput).min(1, 'Tambahkan minimal satu barang').max(200),
})
export type PurchaseInput = z.input<typeof purchaseInput>
export type PurchaseData = z.output<typeof purchaseInput>

export const purchaseListQuery = z.object({
  view: z.enum(['open', 'payable', 'all']).default('open'),
})

export const purchaseCancelInput = z.object({ reason: optionalText(500) })

export const purchaseReceiveInput = z
  .object({
    date: z.iso.date('Tanggal tidak valid'),
    reference: optionalText(100),
    notes: optionalText(1000),
    fileId: optionalId,
    items: z
      .array(
        z.object({
          itemId: z.uuid(),
          qty: decimal('0'),
          /** Put what arrived into warehouse stock (POs without a project). */
          toStock: z.boolean().default(false),
        }),
      )
      .min(1)
      .max(200),
  })
  .refine((r) => r.items.some((i) => isPositive(i.qty)), {
    message: 'Isi jumlah barang yang diterima',
    path: ['items'],
  })
export type PurchaseReceiveInput = z.input<typeof purchaseReceiveInput>
export type PurchaseReceiveData = z.output<typeof purchaseReceiveInput>

export const purchasePaymentInput = z.object({
  accountId: z.uuid('Pilih akun'),
  categoryId: z.uuid('Pilih kategori'),
  date: z.iso.date('Tanggal tidak valid'),
  amount: positiveAmount,
  receiptFileId: fileId,
})
export type PurchasePaymentInput = z.input<typeof purchasePaymentInput>
export type PurchasePaymentData = z.output<typeof purchasePaymentInput>

/** A whole number of pieces typed as text or a number. */
const pieces = z.coerce
  .number({ error: 'Angka tidak valid' })
  .int('Harus bilangan bulat')
  .min(1, 'Minimal 1')
  .max(100_000)

export const stockItemInput = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
  unit: z.string().trim().min(1, 'Satuan wajib diisi').max(20),
  materialId: optionalId,
  minQty: z
    .union([decimal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  location: optionalText(100),
  notes: optionalText(1000),
  active: z.boolean().default(true),
})
export type StockItemInput = z.input<typeof stockItemInput>
export type StockItemData = z.output<typeof stockItemInput>

/** A new stock item, with what is already on the shelf. */
export const stockItemCreateInput = stockItemInput.extend({
  openingQty: decimal('0')
    .optional()
    .transform((v) => v ?? '0'),
  openingCost: z
    .union([decimal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
})
export type StockItemCreateInput = z.input<typeof stockItemCreateInput>
export type StockItemCreateData = z.output<typeof stockItemCreateInput>

export const stockMoveKinds = ['in', 'use', 'return', 'adjust'] as const
export type StockMoveKind = (typeof stockMoveKinds)[number]

/**
 * A change recorded by hand. `qty` is how much came in, went to or came back
 * from a project; for `adjust` it is the counted balance.
 */
export const stockMoveInput = z
  .object({
    kind: z.enum(stockMoveKinds),
    date: z.iso.date('Tanggal tidak valid'),
    qty: decimal(),
    projectId: optionalId,
    unitCost: z
      .union([decimal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    notes: optionalText(500),
  })
  .superRefine((m, ctx) => {
    if (m.kind !== 'adjust' && !isPositive(m.qty)) {
      ctx.addIssue({ code: 'custom', path: ['qty'], message: 'Harus lebih dari 0' })
    }
    if ((m.kind === 'use' || m.kind === 'return') && !m.projectId) {
      ctx.addIssue({ code: 'custom', path: ['projectId'], message: 'Pilih proyek' })
    }
  })
  .transform((m) => ({
    ...m,
    projectId: m.kind === 'use' || m.kind === 'return' ? (m.projectId ?? null) : null,
    unitCost: m.kind === 'in' ? m.unitCost : null,
  }))
export type StockMoveInput = z.input<typeof stockMoveInput>
export type StockMoveData = z.output<typeof stockMoveInput>

export const offcutInput = z.object({
  description: z.string().trim().min(1, 'Nama barang wajib diisi').max(200),
  size: z.string().trim().min(1, 'Ukuran wajib diisi').max(60),
  qty: pieces,
  materialId: optionalId,
  location: optionalText(100),
  sourceProjectId: optionalId,
  notes: optionalText(500),
})
export type OffcutInput = z.input<typeof offcutInput>
export type OffcutData = z.output<typeof offcutInput>

export const offcutStatusInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('use'), projectId: z.uuid('Pilih proyek'), date: z.iso.date() }),
  z.object({ action: z.literal('scrap') }),
  z.object({ action: z.literal('restore') }),
])
export type OffcutStatusInput = z.input<typeof offcutStatusInput>

export const offcutListQuery = z.object({
  view: z.enum(['available', 'all']).default('available'),
})

/** A whole number typed as text; empty → null. */
const optionalWhole = (max: number) =>
  z
    .union([
      z.literal(''),
      z.coerce.number({ error: 'Angka tidak valid' }).int('Harus bilangan bulat').min(0).max(max),
    ])
    .nullish()
    .transform((v) => (v === '' || v === undefined ? null : v))

export const maxUpdatePhotos = 12

export const projectUpdateInput = z
  .object({
    date: z.iso.date('Tanggal tidak valid'),
    percent: optionalWhole(100),
    workDone: optionalText(2000),
    issues: optionalText(1000),
    workers: optionalWhole(500),
    photoIds: z
      .array(z.uuid())
      .max(maxUpdatePhotos, `Maksimal ${maxUpdatePhotos} foto`)
      .default([]),
  })
  .refine((u) => u.percent !== null || u.workDone || u.issues || u.photoIds.length > 0, {
    message: 'Isi progress, pekerjaan, kendala, atau foto',
    path: ['workDone'],
  })
export type ProjectUpdateInput = z.input<typeof projectUpdateInput>
export type ProjectUpdateData = z.output<typeof projectUpdateInput>

// ── Assets ──

/** An optional non-negative decimal; empty → null. */
const optionalDecimal = z
  .union([decimal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null))

/** Like `optionalDecimal`, but leaving it out (undefined) means "work it out". */
const decimalOrAuto = z
  .union([decimal(''), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null))

export const assetInput = z.object({
  code: optionalText(30),
  name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
  category: z.enum(assetCategories, 'Pilih kategori'),
  brand: optionalText(120),
  serialNumber: optionalText(80),
  plateNumber: optionalText(20).transform((v) => (v ? v.toUpperCase().replace(/\s+/g, ' ') : null)),
  status: z.enum(assetStatuses).default('active'),
  purchasedOn: optionalDate,
  purchasePrice: optionalDecimal,
  meterUnit: z
    .union([z.literal(''), z.enum(assetMeterUnits)])
    .nullish()
    .transform((v) => v || null),
  /** The latest reading; a change is dated today. */
  meterReading: optionalDecimal,
  /** Where it is kept when it's not out at a project. */
  location: optionalText(120),
  photoFileId: optionalId,
  notes: optionalText(2000),
})
export type AssetInput = z.input<typeof assetInput>
export type AssetData = z.output<typeof assetInput>

/** Out to a project, or back to a place (the asset's own location when left empty). */
export const assetMoveInput = z.object({
  date: z.iso.date('Tanggal tidak valid'),
  projectId: optionalId,
  location: optionalText(120),
  notes: optionalText(500),
})
export type AssetMoveInput = z.input<typeof assetMoveInput>
export type AssetMoveData = z.output<typeof assetMoveInput>

export const assetMeterInput = z.object({
  date: z.iso.date('Tanggal tidak valid'),
  reading: decimal(),
})
export type AssetMeterInput = z.input<typeof assetMeterInput>
export type AssetMeterData = z.output<typeof assetMeterInput>

export const assetScheduleInput = z
  .object({
    name: z.string().trim().min(1, 'Nama jadwal wajib diisi').max(120),
    intervalMonths: optionalWhole(240),
    intervalMeter: optionalDecimal,
    nextDueOn: optionalDate,
    nextDueMeter: optionalDecimal,
    notes: optionalText(500),
  })
  .superRefine((s, ctx) => {
    if (s.intervalMonths === 0) {
      ctx.addIssue({ code: 'custom', path: ['intervalMonths'], message: 'Minimal 1 bulan' })
    }
    if (s.intervalMeter !== null && !isPositive(s.intervalMeter)) {
      ctx.addIssue({ code: 'custom', path: ['intervalMeter'], message: 'Harus lebih dari 0' })
    }
    if (!s.intervalMonths && !s.intervalMeter && !s.nextDueOn && !s.nextDueMeter) {
      ctx.addIssue({
        code: 'custom',
        path: ['nextDueOn'],
        message: 'Isi tanggal jatuh tempo atau intervalnya',
      })
    }
  })
export type AssetScheduleInput = z.input<typeof assetScheduleInput>
export type AssetScheduleData = z.output<typeof assetScheduleInput>

export const assetServiceInput = z
  .object({
    date: z.iso.date('Tanggal tidak valid'),
    scheduleId: optionalId,
    title: z.string().trim().min(1, 'Isi apa yang dikerjakan').max(200),
    meterReading: optionalDecimal,
    cost: optionalDecimal,
    vendorId: optionalId,
    notes: optionalText(1000),
    /** The schedule's next due; left out → counted from its interval. */
    nextDueOn: z
      .union([z.literal(''), z.iso.date('Tanggal tidak valid'), z.null()])
      .optional()
      .transform((v) => (v === undefined ? undefined : v || null)),
    nextDueMeter: decimalOrAuto,
    /** Also record the cost as money out in the cash book. */
    pay: z
      .object({ accountId: z.uuid('Pilih akun kas'), categoryId: z.uuid('Pilih kategori') })
      .nullish()
      .transform((v) => v ?? null),
    /** The asset's status after this, e.g. back to `active` after a repair. */
    status: z.enum(assetStatuses).optional(),
  })
  .superRefine((s, ctx) => {
    if (s.pay && !(s.cost && isPositive(s.cost))) {
      ctx.addIssue({ code: 'custom', path: ['cost'], message: 'Isi biaya untuk dicatat di kas' })
    }
  })
export type AssetServiceInput = z.input<typeof assetServiceInput>
export type AssetServiceData = z.output<typeof assetServiceInput>

// ── Accounting export ──

/** An account code; empty → null (use the default). */
const accountCode = z
  .string()
  .trim()
  .max(30, 'Maksimal 30 karakter')
  .refine((v) => v === '' || accountCodePattern.test(v), 'Hanya huruf, angka, titik dan tanda -')
  .transform((v) => (v === '' ? null : v))
  .nullish()
  .transform((v) => v ?? null)

export const ledgerSetupInput = z.object({
  fixed: z.partialRecord(z.enum(ledgerKeys), accountCode).default({}),
  cashAccounts: z
    .array(z.object({ id: z.uuid(), code: accountCode }))
    .max(200)
    .default([]),
  categories: z
    .array(z.object({ id: z.uuid(), code: accountCode }))
    .max(500)
    .default([]),
})
export type LedgerSetupInput = z.input<typeof ledgerSetupInput>
export type LedgerSetupData = z.output<typeof ledgerSetupInput>

export const accountingQuery = z
  .object({
    from: z.iso.date('Tanggal tidak valid'),
    to: z.iso.date('Tanggal tidak valid'),
  })
  .refine((q) => q.from <= q.to, { path: ['to'], message: 'Tanggal akhir sebelum tanggal awal' })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= 400 * 86_400_000, {
    path: ['to'],
    message: 'Maksimal satu tahun sekali ekspor',
  })
