import { queryOptions } from '@tanstack/react-query'
import { client, ok } from './api'

export const settingsQuery = queryOptions({
  queryKey: ['settings'],
  queryFn: async () => (await ok(client.api.settings.$get())).json(),
})

export const numberResetLabel = {
  never: 'Tidak pernah (lanjut terus)',
  yearly: 'Tiap tahun',
  monthly: 'Tiap bulan',
} as const

export const numberTokens = [
  { token: '{####}', label: 'nomor urut' },
  { token: '{KODE}', label: 'kode perusahaan' },
  { token: '{YYYY}', label: 'tahun' },
  { token: '{YY}', label: 'tahun 2 digit' },
  { token: '{MM}', label: 'bulan' },
  { token: '{ROMAN}', label: 'bulan romawi' },
  { token: '{DD}', label: 'tanggal' },
] as const
