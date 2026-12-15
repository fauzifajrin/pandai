// Onboarding steps and the sample quote a new tenant starts from.
// Browser-safe: no database imports.
import type { JobKind } from './costing'

/** The six setup steps of a new tenant, in order. */
export const setupSteps = [
  'account',
  'business',
  'branding',
  'catalog',
  'firstQuote',
  'team',
] as const
export type SetupStep = (typeof setupSteps)[number]

export const setupStepInfo: Record<SetupStep, { title: string; hint: string }> = {
  account: { title: 'Daftar akun', hint: 'Akun dan usaha sudah dibuat.' },
  business: {
    title: 'Profil usaha',
    hint: 'Nama usaha, jenis pekerjaan utama, dan status PKP.',
  },
  branding: {
    title: 'Logo & rekening',
    hint: 'Tampil di kop penawaran, invoice dan kwitansi.',
  },
  catalog: {
    title: 'Katalog & template HPP',
    hint: 'Profil baja standar, tarif upah, dan template sesuai jenis pekerjaan.',
  },
  firstQuote: {
    title: 'Penawaran pertama',
    hint: 'Buat dari contoh, lalu kirim ke WhatsApp sendiri sebagai tes.',
  },
  team: { title: 'Undang tim', hint: 'Ajak admin, keuangan, estimator atau mandor.' },
}

/**
 * A step's title and hint as they read now: once the first quote exists, what is
 * left of that step is the WhatsApp test, so it says that.
 */
export function setupStepText(key: SetupStep, done: boolean, hasQuote: boolean) {
  if (key === 'firstQuote' && !done && hasQuote) {
    return {
      title: 'Tes kirim ke WhatsApp sendiri',
      hint: 'Penawaran sudah ada. Kirim tautannya ke WhatsApp sendiri sebagai tes.',
    }
  }
  return setupStepInfo[key]
}

export interface SampleQuote {
  subject: string
  paymentTerms: string
  items: { description: string; details: string; qty: string; unit: string; unitPrice: string }[]
}

/** Example quote content per kind of job, with typical market prices to adjust. */
export const sampleQuotes: Record<JobKind, SampleQuote> = {
  canopy: {
    subject: 'Pembuatan dan pemasangan kanopi baja 6 × 6 m',
    paymentTerms: 'DP 50%, pelunasan setelah pekerjaan selesai',
    items: [
      {
        description: 'Rangka kanopi baja',
        details: 'Kolom pipa 4", balok WF 150, rangka atap hollow 40 × 40',
        qty: '36',
        unit: 'm²',
        unitPrice: '450.000',
      },
      {
        description: 'Atap polycarbonate 6 mm',
        details: 'Termasuk aksesoris dan sealant',
        qty: '36',
        unit: 'm²',
        unitPrice: '210.000',
      },
      {
        description: 'Pengecatan',
        details: 'Cat dasar zinc chromate dan cat finishing',
        qty: '1',
        unit: 'ls',
        unitPrice: '2.500.000',
      },
    ],
  },
  railing: {
    subject: 'Pembuatan dan pemasangan railing tangga stainless',
    paymentTerms: 'DP 50%, pelunasan setelah terpasang',
    items: [
      {
        description: 'Railing stainless SS304',
        details: 'Handrail pipa 1½", tiang pipa 1½" jarak 1 m, 3 baris pipa ¾"',
        qty: '12',
        unit: 'm',
        unitPrice: '1.350.000',
      },
      {
        description: 'Pemasangan',
        details: 'Termasuk dynabolt dan finishing hairline',
        qty: '1',
        unit: 'ls',
        unitPrice: '1.500.000',
      },
    ],
  },
  steel_structure: {
    subject: 'Fabrikasi dan erection struktur baja gudang',
    paymentTerms: 'DP 30%, termin sesuai progres, retensi 5% setelah serah terima',
    items: [
      {
        description: 'Supply dan fabrikasi struktur baja',
        details: 'WF, H-beam, plat sambung, baut mutu tinggi',
        qty: '8.500',
        unit: 'kg',
        unitPrice: '24.000',
      },
      {
        description: 'Erection struktur baja',
        details: 'Termasuk sewa crane dan scaffolding',
        qty: '8.500',
        unit: 'kg',
        unitPrice: '4.500',
      },
      {
        description: 'Pengecatan',
        details: 'Primer dan finishing 2 lapis',
        qty: '8.500',
        unit: 'kg',
        unitPrice: '2.000',
      },
    ],
  },
  grating: {
    subject: 'Pengadaan dan pemasangan steel grating',
    paymentTerms: 'DP 50%, pelunasan setelah barang diterima',
    items: [
      {
        description: 'Steel grating galvanis',
        details: 'Bearing bar 25 × 3 mm, pitch 30 × 100 mm',
        qty: '20',
        unit: 'm²',
        unitPrice: '1.150.000',
      },
      {
        description: 'Pemasangan dan clip grating',
        details: '',
        qty: '20',
        unit: 'm²',
        unitPrice: '95.000',
      },
    ],
  },
  other: {
    subject: 'Pekerjaan fabrikasi besi',
    paymentTerms: 'DP 50%, pelunasan setelah pekerjaan selesai',
    items: [
      {
        description: 'Fabrikasi dan pemasangan',
        details: 'Material, upah dan pengiriman',
        qty: '1',
        unit: 'ls',
        unitPrice: '10.000.000',
      },
    ],
  },
}
