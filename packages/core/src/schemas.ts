// Input schemas shared by the API (validation) and the web app (forms).
// Browser-safe: no database imports.
import { z } from 'zod'

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullish()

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
