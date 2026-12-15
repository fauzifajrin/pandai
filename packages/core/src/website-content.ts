// What a tenant's company website says, checked the same way by the editor and
// the API. Browser-safe: no database imports.
import { z } from 'zod'

const text = (max: number) => z.string().trim().max(max, `Maksimal ${max} karakter`)
const filled = (max: number, message = 'Wajib diisi') => text(max).min(1, message)
const list = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).max(max, `Maksimal ${max} item`)
const fileId = z.uuid().nullable()

export const websiteService = z.object({
  title: filled(60, 'Isi nama layanan'),
  description: text(240),
  tags: list(filled(24), 4),
  photoId: fileId,
})
export type WebsiteService = z.infer<typeof websiteService>

/** A finished job shown on the site, usually picked from the app's projects. */
export const websiteProject = z.object({
  /** The project it came from; its field photos can be picked. */
  projectId: z.uuid().nullable(),
  title: filled(80, 'Isi judul proyek'),
  description: text(400),
  /** Short label on the photo, e.g. "Industri". */
  category: text(30),
  year: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, 'Tahun 4 angka'),
  client: text(80),
  location: text(80),
  scope: text(120),
  material: text(120),
  photoIds: list(z.uuid(), 8),
})
export type WebsiteProject = z.infer<typeof websiteProject>

export const websiteSpec = z.object({ title: filled(60), spec: text(60) })
export const websiteFaq = z.object({
  question: filled(160, 'Isi pertanyaan'),
  answer: filled(800, 'Isi jawaban'),
})

export const websiteContent = z.object({
  // Hero
  /** Highlighted word in the pill above the headline, usually the workshop's city. */
  city: text(30),
  pill: text(80),
  /** Up to three lines; the second is drawn in the accent colour. */
  headline: filled(120, 'Isi judul utama'),
  subheadline: text(400),
  checks: list(filled(60), 3),
  heroPhotoId: fileId,
  heroKicker: text(40),
  heroCaption: text(80),
  heroPlace: text(60),
  /** A short phone clip in the corner of the hero photo. */
  heroVideoId: fileId,
  heroVideoLabel: text(30),
  materials: list(filled(24), 6),
  clients: list(filled(40), 16),
  /** The three lines over the full-screen photo when the page scrolls. */
  introLines: list(filled(40), 3),

  // Services
  servicesTitle: text(100),
  servicesIntro: text(300),
  services: list(websiteService, 8),
  statement: text(400),

  // Projects
  projectsTitle: text(100),
  projectsIntro: text(300),
  projects: list(websiteProject, 6),
  /** Counts from the app (finished projects, customers) and the year founded. */
  showStats: z.boolean(),
  foundedYear: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, 'Tahun 4 angka'),
  specs: list(websiteSpec, 8),

  // FAQ and contact
  faq: list(websiteFaq, 10),
  whatsapp: z
    .string()
    .trim()
    .max(20)
    .refine((v) => v === '' || whatsappDigits(v) !== null, 'Nomor WhatsApp tidak valid'),
  whatsappName: text(40),
  areas: list(filled(30), 10),
  /** What Google Maps searches for; the address when empty. */
  mapsQuery: text(200),
  about: text(300),
  replyNote: text(60),
})
export type WebsiteContent = z.infer<typeof websiteContent>

/** Lowercase letters, digits and dashes, 3 to 40 long, no dash at either end. */
export const websiteSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/,
    'Alamat 3–40 huruf kecil, angka atau tanda minus, tanpa minus di awal atau akhir',
  )

export const websiteInput = z.object({ slug: websiteSlug, content: websiteContent })
export type WebsiteInput = z.infer<typeof websiteInput>

/** What a visitor sends through the quote form. */
export const websiteLeadInput = z.object({
  /** Up to eight services plus "Lainnya". */
  jobs: list(filled(60), 9).default([]),
  size: text(200).default(''),
  location: text(120).default(''),
  when: text(40).default(''),
  name: filled(80, 'Isi nama'),
  company: text(120).default(''),
  phone: z
    .string()
    .trim()
    .min(1, 'Isi nomor WhatsApp atau HP')
    .max(30)
    .regex(/^[0-9+()\-.\s]+$/, 'Nomor hanya boleh angka, spasi, +, - atau titik')
    .refine(phoneDigitsOk, 'Nomor harus 8–15 angka'),
  /** Left empty by people; bots fill every field. */
  hp: z.string().max(200).optional(),
  /** One per filled-in form, so a resend of the same request is kept once. */
  rid: z.string().max(64).optional(),
})
export type WebsiteLeadInput = z.infer<typeof websiteLeadInput>

/** A phone number a person could call back: 8 to 15 digits, separators aside. Mirrored in site.js. */
export function phoneDigitsOk(phone: string) {
  const n = phone.replace(/\D/g, '').length
  return n >= 8 && n <= 15
}

/** "0812-3456-7890" or "+62 812…" → "6281234567890". Null for landlines and anything else. */
export function whatsappDigits(phone: string | null | undefined) {
  if (!phone) return null
  let digits = phone.replace(/\D/g, '')
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  else if (digits.startsWith('8')) digits = `62${digits}`
  return /^628\d{7,12}$/.test(digits) ? digits : null
}

/** "6282114940953" → "0821-1494-0953". */
export function formatWhatsapp(digits: string) {
  const local = `0${digits.slice(2)}`
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3')
}

/** A website address from the company name: "CV. Maju Las Abadi" → "maju-las-abadi". */
export function suggestSlug(name: string) {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^\s*(pt|cv|ud|tb|pd)\b\.?\s*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return slug.length >= 3 ? slug : `${slug || 'situs'}-web`
}

/** The headline split into its lines, at most three. */
export const headlineLines = (headline: string) =>
  headline
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3)

/**
 * A first draft for a steel and stainless workshop. Only general claims: the
 * tenant adds its own projects, photos and clients.
 */
export function defaultWebsiteContent({
  city,
  whatsapp,
}: {
  city: string
  whatsapp: string
}): WebsiteContent {
  return {
    city,
    pill: 'Workshop fabrikasi baja & stainless',
    headline: 'Baja & stainless,\ndibuat presisi,\ndipasang rapi.',
    subheadline:
      'Railing, tangga, kanopi, pagar, sampai struktur baja. Kami ukur di lokasi, buat di workshop sendiri, lalu pasang sampai serah terima.',
    checks: [
      'Survey & ukur di lokasi',
      'Penawaran tertulis & rinci',
      'Serah terima dengan berita acara',
    ],
    heroPhotoId: null,
    heroKicker: '',
    heroCaption: '',
    heroPlace: '',
    heroVideoId: null,
    heroVideoLabel: 'Dari lapangan',
    materials: ['SUS 304', 'SUS 201', 'Galvanis', 'Besi hollow'],
    clients: [],
    introLines: [
      'Diukur di lokasi.',
      'Dibuat di workshop sendiri.',
      'Dipasang sampai serah terima.',
    ],
    servicesTitle: 'Satu workshop untuk pekerjaan besi & stainless.',
    servicesIntro:
      'Untuk pabrik, gudang, toko, dan rumah — dari satu set railing sampai struktur mezzanine.',
    services: [
      {
        title: 'Railing & handrail',
        description: 'Railing tangga, balkon, dan area kerja dari stainless atau besi.',
        tags: ['SUS 304', 'SUS 201', 'besi hitam'],
        photoId: null,
      },
      {
        title: 'Tangga & platform',
        description: 'Tangga kerja, bordes, dan platform maintenance lengkap dengan railing.',
        tags: ['grating', 'galvanis'],
        photoId: null,
      },
      {
        title: 'Kanopi & carport',
        description: 'Rangka kanopi untuk teras, area parkir, dan gudang.',
        tags: ['besi hollow', 'baja ringan'],
        photoId: null,
      },
      {
        title: 'Pagar & main gate',
        description: 'Pagar dan gerbang geser untuk rumah, gudang, dan kawasan.',
        tags: ['gerbang geser', 'pagar panel'],
        photoId: null,
      },
      {
        title: 'Struktur baja',
        description: 'Rangka atap, mezzanine, dan struktur pendukung dari profil baja.',
        tags: ['WF', 'H-beam', 'mezzanine'],
        photoId: null,
      },
      {
        title: 'Fabrikasi stainless custom',
        description: 'Meja, bak cuci, doorsill, sampai ducting — dibuat sesuai gambar atau ukuran.',
        tags: ['meja', 'bak cuci', 'ducting'],
        photoId: null,
      },
    ],
    statement:
      'Harga keluar setelah ukuran jelas. Ukuran yang meleset atau material yang salah pilih bikin biaya membengkak — karena itu kami ukur dulu, baru kasih angka.',
    projectsTitle: 'Hasil kerja, langsung dari lapangan.',
    projectsIntro: 'Foto dari proyek yang sudah kami kerjakan — bukan gambar stok.',
    projects: [],
    showStats: true,
    foundedYear: '',
    specs: [],
    faq: [
      {
        question: 'Bisa kerja dari gambar kerja kami sendiri?',
        answer:
          'Bisa. Kirim gambarnya (PDF atau foto) lewat WhatsApp. Kami hitung sesuai gambar, lalu cocokkan ukurannya di lokasi sebelum produksi.',
      },
      {
        question: 'Bedanya SUS 304 dan SUS 201?',
        answer:
          'SUS 304 lebih tahan karat — cocok untuk area basah, luar ruangan, dan industri makanan atau kimia. SUS 201 lebih ekonomis untuk area dalam ruangan yang kering.',
      },
      {
        question: 'Berapa lama pengerjaannya?',
        answer:
          'Tergantung jenis dan volume pekerjaan. Perkiraan waktu kami sampaikan bersama penawaran, supaya jadwal bisa direncanakan dari awal.',
      },
      {
        question: 'Bagaimana sistem pembayarannya?',
        answer:
          'Bertahap sesuai termin yang tertulis di penawaran, misalnya DP lalu pelunasan setelah serah terima. Setiap pembayaran mendapat invoice dan kwitansi.',
      },
    ],
    whatsapp,
    whatsappName: '',
    areas: city ? [city] : [],
    mapsQuery: '',
    about: 'Fabrikasi baja dan stainless untuk pabrik, gudang, dan bangunan.',
    replyNote: 'Biasanya membalas di jam kerja',
  }
}

/** Every file the content points at, so the public site serves only those. */
export function websiteFileIds(content: WebsiteContent) {
  const ids = new Set<string>()
  const add = (id: string | null) => {
    if (id) ids.add(id)
  }
  add(content.heroPhotoId)
  add(content.heroVideoId)
  for (const s of content.services) add(s.photoId)
  for (const p of content.projects) for (const id of p.photoIds) ids.add(id)
  return ids
}
