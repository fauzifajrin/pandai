// Surat jalan and BAST: statuses, labels and the BAST wording. Browser-safe.

export const deliveryStatuses = ['draft', 'sent', 'delivered', 'cancelled'] as const
export type DeliveryStatus = (typeof deliveryStatuses)[number]

export const deliveryStatusLabel: Record<DeliveryStatus, string> = {
  draft: 'Draft',
  sent: 'Dikirim',
  delivered: 'Diterima',
  cancelled: 'Dibatalkan',
}

export const bastStatuses = ['draft', 'signed', 'cancelled'] as const
export type BastStatus = (typeof bastStatuses)[number]

export const bastStatusLabel: Record<BastStatus, string> = {
  draft: 'Draft',
  signed: 'Ditandatangani',
  cancelled: 'Dibatalkan',
}

const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const months = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

/** "Pada hari ini Selasa tanggal 08 bulan Desember tahun 2026" for a YYYY-MM-DD date. */
export function bastOpening(date: string) {
  const [y = '', m = '', d = ''] = date.split('-')
  const day = days[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? ''
  return `Pada hari ini ${day} tanggal ${d} bulan ${months[Number(m) - 1] ?? m} tahun ${y}`
}

/** The handover statement printed on a BAST. */
export function bastStatement({
  scopeOfWork,
  progress,
}: {
  scopeOfWork: string
  progress: number
}) {
  return (
    'PIHAK PERTAMA dan PIHAK KEDUA secara bersama-sama telah melakukan pemeriksaan lapangan ' +
    `untuk pekerjaan ${scopeOfWork} dengan prestasi ${progress}% dan dalam keadaan baik, ` +
    'selanjutnya PIHAK KEDUA menyerahkan kepada PIHAK PERTAMA, dan PIHAK PERTAMA menerimanya ' +
    'dengan baik sesuai dengan spesifikasi yang telah disepakati sebelumnya.'
  )
}
