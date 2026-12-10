// Asset categories, statuses and when a service schedule comes due.
// Browser-safe: the asset pages and the API share it.
import { addMonths, daysBetween } from './plans'

export const assetCategories = [
  'welding',
  'power',
  'vehicle',
  'lifting',
  'tool',
  'property',
  'office',
  'other',
] as const
export type AssetCategory = (typeof assetCategories)[number]

export const assetCategoryLabel: Record<AssetCategory, string> = {
  welding: 'Mesin las & potong',
  power: 'Genset & kompresor',
  vehicle: 'Kendaraan',
  lifting: 'Alat angkat & berat',
  tool: 'Perkakas & mesin kerja',
  property: 'Tanah & bangunan',
  office: 'Kantor & elektronik',
  other: 'Lainnya',
}

export const assetStatuses = ['active', 'repair', 'broken', 'retired'] as const
export type AssetStatus = (typeof assetStatuses)[number]

export const assetStatusLabel: Record<AssetStatus, string> = {
  active: 'Siap pakai',
  repair: 'Diservis',
  broken: 'Rusak',
  retired: 'Tidak dipakai lagi',
}

export const assetMeterUnits = ['km', 'hours'] as const
export type AssetMeterUnit = (typeof assetMeterUnits)[number]

export const meterUnitLabel: Record<AssetMeterUnit, string> = { km: 'km', hours: 'jam' }

/** What the meter is called on the form: a vehicle's odometer, a genset's hour meter. */
export const meterLabel: Record<AssetMeterUnit, string> = {
  km: 'Odometer (km)',
  hours: 'Jam kerja (hour meter)',
}

/** Common schedules, offered as suggestions per category. */
export const scheduleSuggestions: Record<
  AssetCategory,
  { name: string; months?: number; meter?: number }[]
> = {
  welding: [
    { name: 'Servis & bersihkan mesin', months: 6 },
    { name: 'Cek kabel & stang las', months: 3 },
  ],
  power: [
    { name: 'Ganti oli', meter: 250 },
    { name: 'Servis besar', meter: 1000 },
  ],
  vehicle: [
    { name: 'Servis berkala', months: 6, meter: 5000 },
    { name: 'Pajak STNK tahunan', months: 12 },
    { name: 'Ganti plat & STNK 5 tahun', months: 60 },
    { name: 'Uji KIR', months: 6 },
  ],
  lifting: [
    { name: 'Inspeksi & sertifikat (SIA/SILO)', months: 12 },
    { name: 'Servis berkala', months: 6 },
  ],
  tool: [{ name: 'Servis & ganti sikat karbon', months: 6 }],
  property: [
    { name: 'PBB', months: 12 },
    { name: 'Perawatan bangunan', months: 12 },
  ],
  office: [{ name: 'Servis', months: 12 }],
  other: [{ name: 'Servis', months: 6 }],
}

/** A date due within this many days shows as coming up. */
export const DUE_SOON_DAYS = 14
/** A meter due within this share of its interval shows as coming up. */
export const DUE_SOON_METER_SHARE = 0.1

/** `overdue` covers "today" and "reached": it's time to do it. `none`: nothing planned. */
export type DueState = 'overdue' | 'soon' | 'ok' | 'none'

export interface DueInput {
  nextDueOn: string | null
  nextDueMeter: string | null
  intervalMeter: string | null
}

export interface Due {
  state: DueState
  /** Days until the due date; 0 today, negative when past. */
  days: number | null
  /** km or hours left until the due reading; 0 or less when reached. */
  meterLeft: number | null
}

/** Whichever of the date and the meter reading comes first decides. */
export function scheduleDue(s: DueInput, meterReading: string | null, today: string): Due {
  const days = s.nextDueOn ? daysBetween(today, s.nextDueOn) : null
  const meterLeft =
    s.nextDueMeter !== null && meterReading !== null
      ? Number(s.nextDueMeter) - Number(meterReading)
      : null
  if (days === null && s.nextDueMeter === null) return { state: 'none', days, meterLeft }
  const soonMeter = s.intervalMeter ? Number(s.intervalMeter) * DUE_SOON_METER_SHARE : 0
  const state: DueState =
    (days !== null && days <= 0) || (meterLeft !== null && meterLeft <= 0)
      ? 'overdue'
      : (days !== null && days <= DUE_SOON_DAYS) || (meterLeft !== null && meterLeft <= soonMeter)
        ? 'soon'
        : 'ok'
  return { state, days, meterLeft }
}

const dueRank: Record<DueState, number> = { overdue: 0, soon: 1, ok: 2, none: 3 }

/** The most pressing of several dues. */
export const worstDue = (dues: DueState[]): DueState =>
  dues.reduce<DueState>((worst, d) => (dueRank[d] < dueRank[worst] ? d : worst), 'none')

/**
 * The next due after a service on `date`: the interval counted from the day it
 * was done and from the reading at the time. Null when the schedule has no
 * such interval (a one-off).
 */
export function nextDueAfter(
  s: { intervalMonths: number | null; intervalMeter: string | null },
  date: string,
  meterReading: string | null,
) {
  return {
    nextDueOn: s.intervalMonths ? addMonths(date, s.intervalMonths) : null,
    nextDueMeter:
      s.intervalMeter && meterReading !== null
        ? String(Number(meterReading) + Number(s.intervalMeter))
        : null,
  }
}

/** "3 hari lagi", "hari ini", "lewat 5 hari", "sisa 120 jam", "lewat 40 km". */
export function describeDue(due: Due, unit: AssetMeterUnit | null) {
  const parts: string[] = []
  if (due.days !== null) {
    parts.push(
      due.days === 0
        ? 'hari ini'
        : due.days > 0
          ? `${due.days} hari lagi`
          : `lewat ${-due.days} hari`,
    )
  }
  if (due.meterLeft !== null && unit) {
    const n = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
    const label = meterUnitLabel[unit]
    parts.push(
      due.meterLeft > 0
        ? `sisa ${n.format(due.meterLeft)} ${label}`
        : due.meterLeft === 0
          ? `sudah ${label} servis`
          : `lewat ${n.format(-due.meterLeft)} ${label}`,
    )
  }
  return parts.join(' · ')
}
