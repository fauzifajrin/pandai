// What the assistant can look up. Every tool is a GET on the app's own API, made
// with the member's own session, so the assistant sees exactly what the member
// may see (role, plan, hidden prices, tenant) and can never change anything.
// The one that prepares a quote only hands a draft to the chat; the member saves it.
import { QUOTE_DRAFT_TOOL, type QuoteDraft } from '@fabrikasi/core/assistant'
import { calculateTotals, formatDecimalInput, formatRupiah } from '@fabrikasi/core/money'
import { addDays } from '@fabrikasi/core/numbering'
import { can, type Permission } from '@fabrikasi/core/permissions'
import { type Tool, tool } from 'ai'
import { z } from 'zod'
import { env } from '../env'

type Json = Record<string, unknown>
export type ApiGet = (path: string) => Promise<Json & { error?: string }>

/** GETs on the app's API as the member who asked, in-process. */
export function memberApi(headers: Headers): ApiGet {
  const origin = new URL(env.BETTER_AUTH_URL).origin
  const cookie = headers.get('cookie') ?? ''
  return async (path) => {
    // Imported late: the app imports the assistant routes.
    const { app } = await import('../app')
    const res = await app.request(`${origin}${path}`, { headers: { cookie, origin } })
    const body = (await res.json().catch(() => null)) as Json | null
    if (!res.ok) {
      const message = typeof body?.message === 'string' ? body.message : null
      return { error: message ?? `Data tidak bisa dibuka (${res.status})` }
    }
    return Array.isArray(body) ? { rows: body } : (body ?? {})
  }
}

// Shrinking results: the model needs names, dates and amounts, not ids and bookkeeping.

const dropped = new Set(['tenantId', 'createdBy', 'updatedAt', 'createdAt', 'source', 'importId'])
const money = /^-?\d+\.\d+$/

/** Removes ids, empty values and bookkeeping; trims long text and trailing zeros. */
export function tidy(value: unknown): unknown {
  if (value === null || value === undefined || value === '') return undefined
  if (typeof value === 'string') {
    if (money.test(value)) return value.replace(/\.?0+$/, '') || '0'
    return value.length > 300 ? `${value.slice(0, 297)}…` : value
  }
  if (Array.isArray(value)) {
    const items = value.map(tidy).filter((v) => v !== undefined)
    return items.length ? items : undefined
  }
  if (typeof value === 'object') {
    const out: Json = {}
    for (const [k, v] of Object.entries(value)) {
      if (k === 'id' || k.endsWith('Id') || dropped.has(k)) continue
      const t = tidy(v)
      if (t !== undefined) out[k] = t
    }
    return Object.keys(out).length ? out : undefined
  }
  return value
}

/** "Pak Andi" → "Andi": a greeting isn't part of a customer's name. */
const withoutHonorific = (name: string) =>
  name.replace(/^(bapak|bpk\.?|pak|ibu|bu|mas|mbak|mba|kak|koh|cik|ci)\s+/i, '')

/** Rows that mention `query` anywhere in their text (case-insensitive). */
function matching<T>(rows: T[], query: string | undefined) {
  const q = query?.trim().toLowerCase()
  if (!q) return rows
  const words = q.split(/\s+/)
  return rows.filter((r) => {
    const text = JSON.stringify(r).toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

/** The first `max` rows, tidied and linked to their page, with how many matched. */
function listed(rows: Json[], max: number, link: ((row: Json) => string) | null) {
  return {
    jumlah: rows.length,
    ...(rows.length > max ? { catatan: `Hanya ${max} teratas yang ditampilkan` } : {}),
    data: rows
      .slice(0, max)
      .map((r) => ({ ...(tidy(r) as Json), ...(link ? { link: link(r) } : {}) })),
  }
}

const search = z
  .string()
  .max(100)
  .optional()
  .describe('Kata kunci: nama pelanggan, nomor dokumen, nama proyek, dll. Kosongkan untuk semua.')
const max = z.number().int().min(1).max(50).default(15).describe('Paling banyak berapa baris')
const period = z
  .string()
  .regex(/^\d{4}(-(0[1-9]|1[0-2]|Q[1-4]))?$/)
  .optional()
  .describe('Bulan "2026-11", kuartal "2026-Q3", atau tahun "2026". Kosong: bulan ini.')

const rowsOf = (body: Json) => (Array.isArray(body.rows) ? (body.rows as Json[]) : [])

interface Entry {
  /** Offered only to members holding one of these. */
  needs?: Permission[]
  make: (get: ApiGet, ctx: { can: (p: Permission) => boolean }) => Tool
}

const entries: Record<string, Entry> = {
  ringkasan_usaha: {
    make: (get) =>
      tool({
        description:
          'Ringkasan usaha saat ini seperti di Dashboard: saldo kas, piutang, proyek berjalan, penawaran yang menunggu, leads, stok menipis, laba proyek. Hanya bagian yang boleh dilihat user. Pakai untuk pertanyaan umum seperti "apa yang perlu diurus hari ini".',
        inputSchema: z.object({}),
        execute: async () => tidy(await get('/api/dashboard')),
      }),
  },

  daftar_invoice: {
    needs: ['invoices.view'],
    make: (get) =>
      tool({
        description:
          'Daftar invoice/tagihan ke pelanggan dengan sisa tagihan, jatuh tempo dan status. Juga total piutang.',
        inputSchema: z.object({
          status: z
            .enum(['belum_lunas', 'lewat_jatuh_tempo', 'draft', 'lunas', 'batal', 'semua'])
            .default('belum_lunas'),
          cari: search,
          maks: max,
        }),
        execute: async ({ status, cari, maks }) => {
          const view = {
            belum_lunas: 'open',
            lewat_jatuh_tempo: 'overdue',
            draft: 'draft',
            lunas: 'paid',
            batal: 'cancelled',
            semua: 'all',
          }[status]
          const body = await get(`/api/invoices?view=${view}`)
          if (body.error) return body
          const rows = matching(rowsOf(body), cari)
          // The total covers every customer, also when `cari` narrows the list.
          return {
            hariIni: body.today,
            totalPiutangSemuaPelanggan: tidy(body.summary),
            ...listed(rows, maks, (r) => `/invoice/${r.id}`),
          }
        },
      }),
  },

  piutang_per_pelanggan: {
    needs: ['invoices.view'],
    make: (get) =>
      tool({
        description:
          'Piutang (tagihan yang belum dibayar) dikelompokkan per pelanggan, dengan umur piutang (belum jatuh tempo, 1-30, 31-60, 61-90, >90 hari).',
        inputSchema: z.object({ cari: search, maks: max }),
        execute: async ({ cari, maks }) => {
          const body = await get('/api/invoices/aging')
          if (body.error) return body
          const customers = matching((body.customers as Json[]) ?? [], cari).map(
            (c): Json => ({
              ...c,
              invoices: ((c.invoices as Json[]) ?? []).map((i) => ({
                number: i.number,
                dueDate: i.dueDate,
                balance: i.balance,
                daysOverdue: i.daysOverdue,
                link: `/invoice/${i.id}`,
              })),
            }),
          )
          // The totals cover every customer, also when `cari` narrows the list.
          return {
            hariIni: body.today,
            totalSemuaPelanggan: tidy(body.total),
            umurSemuaPelanggan: tidy(body.buckets),
            halaman: '/invoice/aging',
            ...listed(customers, maks, null),
          }
        },
      }),
  },

  saldo_kas: {
    needs: ['cash.view'],
    make: (get) =>
      tool({
        description:
          'Saldo setiap akun kas dan bank saat ini. Akun yang diarsipkan tidak dihitung di "Semua akun".',
        inputSchema: z.object({}),
        execute: async () => {
          const body = await get('/api/cash/accounts')
          if (body.error) return body
          return listed(rowsOf(body), 50, (r) => `/kas?akun=${r.id}`)
        },
      }),
  },

  buku_kas: {
    needs: ['cash.view'],
    make: (get) =>
      tool({
        description:
          'Buku kas untuk satu periode: saldo awal, uang masuk, uang keluar, saldo akhir, rincian per kategori, dan transaksinya. Bisa disaring per akun, kategori, arah (masuk/keluar) atau kata kunci. Transfer antar akun ditandai internal dan tidak dihitung sebagai masuk/keluar.',
        inputSchema: z.object({
          periode: period,
          akun: z.string().max(100).optional().describe('Nama akun kas/bank. Kosong: semua akun.'),
          kategori: z.string().max(100).optional().describe('Nama kategori, mis. "Material"'),
          arah: z.enum(['masuk', 'keluar', 'semua']).default('semua'),
          cari: search,
          maks: max,
        }),
        execute: async ({ periode, akun, kategori, arah, cari, maks }) => {
          const params = new URLSearchParams()
          if (periode) params.set('period', periode)
          const pick = async (path: string, name: string | undefined, what: string) => {
            if (!name) return null
            const options = rowsOf(await get(path))
            const found =
              options.find((o) => String(o.name).toLowerCase() === name.toLowerCase()) ??
              matching(options, name)[0]
            if (!found) {
              return {
                error: `${what} "${name}" tidak ada. Pilihan: ${options.map((o) => o.name).join(', ')}`,
              }
            }
            return { id: String(found.id) }
          }
          const account = await pick('/api/cash/accounts', akun, 'Akun')
          if (account && 'error' in account) return account
          const category = await pick('/api/cash/categories', kategori, 'Kategori')
          if (category && 'error' in category) return category
          if (account) params.set('account', account.id)
          if (category) params.set('category', category.id)

          const body = await get(`/api/cash/transactions?${params}`)
          if (body.error) return body
          const all = rowsOf(body)
          const counted = all.filter((r) => !r.internal)
          const byCategory = (direction: string) => {
            const totals = new Map<string, number>()
            for (const r of counted.filter((x) => x.direction === direction)) {
              const k = String(r.categoryName ?? 'Tanpa kategori')
              totals.set(k, (totals.get(k) ?? 0) + Number(r.amount))
            }
            return [...totals.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 8)
              .map(([nama, total]) => ({ nama, total: Math.round(total) }))
          }
          let rows = all
          if (arah !== 'semua')
            rows = rows.filter((r) => r.direction === (arah === 'masuk' ? 'in' : 'out'))
          rows = matching(rows, cari)
          return {
            periode: tidy(body.period),
            ringkasan: tidy(body.summary),
            keluarPerKategori: byCategory('out'),
            masukPerKategori: byCategory('in'),
            ...listed(rows, maks, (r) => `/kas/${r.id}`),
          }
        },
      }),
  },

  daftar_proyek: {
    needs: ['projects.view'],
    make: (get) =>
      tool({
        description:
          'Daftar proyek dengan tahap (persiapan, fabrikasi, kirim/pasang, selesai, retensi), pelanggan, target selesai, progres dan nilai kontrak (kalau boleh dilihat).',
        inputSchema: z.object({
          tampilan: z.enum(['berjalan', 'selesai', 'ditutup', 'semua']).default('berjalan'),
          cari: search,
          maks: max,
        }),
        execute: async ({ tampilan, cari, maks }) => {
          const view = { berjalan: 'active', selesai: 'done', ditutup: 'closed', semua: 'all' }[
            tampilan
          ]
          const body = await get(`/api/projects?view=${view}`)
          if (body.error) return body
          return listed(matching(rowsOf(body), cari), maks, (r) => `/proyek/${r.id}`)
        },
      }),
  },

  detail_proyek: {
    needs: ['projects.view'],
    make: (get, { can }) =>
      tool({
        description:
          'Detail satu proyek: data proyek, termin, progres, dan (kalau boleh dilihat) uang masuk dan biaya dari buku kas. Cari pakai nomor atau nama proyek.',
        inputSchema: z.object({
          proyek: z.string().min(1).max(100).describe('Nomor atau nama proyek'),
        }),
        execute: async ({ proyek }) => {
          const list = await get('/api/projects?view=all')
          if (list.error) return list
          const rows = rowsOf(list)
          const exact = rows.filter(
            (r) => String(r.number).toLowerCase() === proyek.trim().toLowerCase(),
          )
          const found = exact.length ? exact : matching(rows, proyek)
          if (found.length === 0) return { error: `Proyek "${proyek}" tidak ditemukan` }
          if (found.length > 1) {
            return {
              catatan: 'Ada beberapa proyek yang cocok, tanyakan yang mana',
              ...listed(found, 10, (r) => `/proyek/${r.id}`),
            }
          }
          const id = String(found[0]?.id)
          const detail = await get(`/api/projects/${id}`)
          const cash =
            can('projects.value') && can('cash.view') ? await get(`/api/projects/${id}/cash`) : null
          return {
            link: `/proyek/${id}`,
            proyek: tidy(detail),
            ...(cash && !cash.error ? { kas: tidy(cash) } : {}),
          }
        },
      }),
  },

  daftar_penawaran: {
    needs: ['quotes.view'],
    make: (get) =>
      tool({
        description:
          'Daftar penawaran harga (quotation) dengan status, pelanggan, nilai, tanggal dan masa berlaku. "terkirim" berarti sudah dikirim dan menunggu jawaban pelanggan.',
        inputSchema: z.object({
          status: z
            .enum(['draft', 'terkirim', 'diterima', 'ditolak', 'batal', 'semua'])
            .default('terkirim'),
          cari: search,
          maks: max,
        }),
        execute: async ({ status, cari, maks }) => {
          const value = {
            draft: 'draft',
            terkirim: 'sent',
            diterima: 'accepted',
            ditolak: 'rejected',
            batal: 'cancelled',
            semua: null,
          }[status]
          const body = await get(`/api/quotes${value ? `?status=${value}` : ''}`)
          if (body.error) return body
          const rows = rowsOf(body).map(
            (r): Json => ({ ...r, sudahJadiProyek: Boolean(r.projectId) }),
          )
          return listed(matching(rows, cari), maks, (r) => `/penawaran/${r.id}`)
        },
      }),
  },

  riwayat_harga: {
    needs: ['quotes.view'],
    make: (get) =>
      tool({
        description:
          'Harga yang pernah dipakai di penawaran sebelumnya untuk pekerjaan atau item yang mirip, terbaru dulu: uraian, rincian, satuan, harga satuan, pelanggan dan nomor penawarannya. Pakai saat menyiapkan penawaran yang harganya tidak disebut user, atau saat user bertanya "biasanya harga X berapa".',
        inputSchema: z.object({
          cari: z
            .string()
            .min(1)
            .max(100)
            .describe(
              'Satu atau dua kata inti pekerjaannya, mis. "kanopi", "pagar hollow", "railing". Semua kata harus ada, jadi jangan terlalu panjang.',
            ),
          maks: max,
        }),
        execute: async ({ cari, maks }) => {
          const body = await get(`/api/quotes/items?q=${encodeURIComponent(cari)}`)
          if (body.error) return body
          const rows = rowsOf(body)
          if (rows.length === 0) {
            return { jumlah: 0, catatan: `Belum ada penawaran dengan item "${cari}"` }
          }
          return listed(rows, maks, (r) => `/penawaran/${r.quoteId}`)
        },
      }),
  },

  [QUOTE_DRAFT_TOOL]: {
    needs: ['quotes.edit'],
    make: (get) =>
      tool({
        description:
          'Menyiapkan draft penawaran dari permintaan user, lalu menampilkannya sebagai kartu dengan tombol untuk membukanya di form penawaran. Draft TIDAK disimpan: user mengecek dan menyimpannya sendiri di form. Panggil lagi dengan isi lengkap kalau user minta perubahan.',
        inputSchema: z.object({
          pelanggan: z
            .string()
            .max(200)
            .optional()
            .describe('Nama pelanggan seperti yang ditulis user. Kosongkan kalau tidak disebut.'),
          up: z
            .string()
            .max(200)
            .optional()
            .describe('Orang yang dituju (Up.), kalau disebut, mis. "Bapak Hendra"'),
          perihal: z
            .string()
            .min(1)
            .max(300)
            .describe('Perihal / pekerjaan, mis. "Penawaran Harga Pembuatan Pagar Besi"'),
          item: z
            .array(
              z.object({
                uraian: z
                  .string()
                  .min(1)
                  .max(500)
                  .describe('Nama pekerjaan atau barang, singkat, mis. "Pembuatan kanopi alderon"'),
                rincian: z
                  .string()
                  .max(2000)
                  .optional()
                  .describe('Spesifikasi: material, ukuran, finishing, termasuk/tidak termasuk'),
                qty: z.number().positive().describe('Jumlah, angka biasa, mis. 15 atau 2.5'),
                satuan: z
                  .string()
                  .min(1)
                  .max(20)
                  .describe('Satuan: m, m1, m², kg, unit, set, ls, btg, lbr, titik'),
                hargaSatuan: z
                  .number()
                  .min(0)
                  .nullish()
                  .describe(
                    'Harga per satuan dalam rupiah, angka biasa (850rb = 850000). Kosongkan kalau harganya belum diketahui.',
                  ),
                diskon: z
                  .number()
                  .min(0)
                  .optional()
                  .describe('Potongan dalam rupiah untuk baris ini (bukan persen)'),
              }),
            )
            .min(1)
            .max(30),
          pajak: z
            .enum(['ppn_dpp_nilai_lain', 'ppn', 'tanpa_ppn'])
            .optional()
            .describe(
              'Hanya kalau user menyebut pajak: "ppn" = PPN dari harga penuh, "ppn_dpp_nilai_lain" = PPN dengan DPP nilai lain 11/12, "tanpa_ppn" = tanpa PPN atau harga sudah termasuk PPN. Kosong: pakai pengaturan usaha.',
            ),
          berlakuHari: z
            .number()
            .int()
            .min(1)
            .max(365)
            .optional()
            .describe('Masa berlaku dalam hari, hanya kalau disebut user'),
          syaratBayar: z
            .string()
            .max(300)
            .optional()
            .describe('Termin pembayaran kalau disebut, mis. "DP 50%, pelunasan setelah selesai"'),
          catatanInternal: z
            .string()
            .max(2000)
            .optional()
            .describe('Catatan untuk tim (tidak dicetak), kalau perlu'),
        }),
        execute: async (input) => {
          const defaults = await get('/api/quotes/defaults')
          if (defaults.error) return defaults

          // The customer: one that matches, a new one, or none named.
          let customer: Json | null = null
          let newCustomerName: string | null = null
          const named = input.pelanggan?.trim()
          if (named) {
            const list = await get('/api/customers')
            if (list.error) return list
            const rows = rowsOf(list)
            const exact = rows.filter((r) => String(r.name).toLowerCase() === named.toLowerCase())
            const found = exact.length ? exact : matching(rows, withoutHonorific(named))
            if (found.length > 1) {
              return {
                error: `Ada ${found.length} pelanggan yang cocok dengan "${named}": ${found
                  .slice(0, 8)
                  .map((r) => r.name)
                  .join(
                    ', ',
                  )}. Tanyakan ke user yang mana, lalu siapkan lagi dengan nama persisnya.`,
              }
            }
            customer = found[0] ?? null
            if (!customer) newCustomerName = named
          }

          const taxMode = input.pajak
            ? input.pajak === 'tanpa_ppn'
              ? 'none'
              : input.pajak
            : (defaults.taxMode as QuoteDraft['taxMode'])
          const lines = input.item.map((i) => ({
            qty: String(i.qty),
            unitPrice: String(i.hargaSatuan ?? 0),
            discount: String(i.diskon ?? 0),
          }))
          const tooMuch = input.item.find(
            (i) => (i.diskon ?? 0) > i.qty * (i.hargaSatuan ?? 0) + 0.005,
          )
          if (tooMuch) {
            return { error: `Diskon "${tooMuch.uraian}" lebih besar dari jumlah barisnya` }
          }
          const totals = calculateTotals(lines, { mode: taxMode, rate: String(defaults.taxRate) })

          const draft: QuoteDraft = {
            customerId: customer ? String(customer.id) : '',
            customerName: customer ? String(customer.name) : (newCustomerName ?? null),
            newCustomerName,
            attention:
              input.up?.trim() || (customer?.contactName ? String(customer.contactName) : ''),
            subject: input.perihal.trim(),
            validDays: input.berlakuHari ?? null,
            paymentTerms: input.syaratBayar?.trim() ?? '',
            notes: input.catatanInternal?.trim() ?? '',
            taxMode,
            items: input.item.map((i) => ({
              description: i.uraian.trim(),
              details: i.rincian?.trim() ?? '',
              qty: formatDecimalInput(i.qty),
              unit: i.satuan.trim(),
              unitPrice: i.hargaSatuan == null ? '' : formatDecimalInput(i.hargaSatuan),
              discount: i.diskon ? formatDecimalInput(i.diskon) : '',
            })),
            totals: { subtotal: totals.subtotal, tax: totals.tax, total: totals.total },
          }
          const unpriced = input.item.filter((i) => i.hargaSatuan == null).map((i) => i.uraian)
          return {
            draft,
            ringkasan: {
              status:
                'Draft BELUM disimpan. User membukanya lewat tombol di kartu draft, mengecek, lalu klik Simpan draft.',
              pelanggan: draft.customerName ?? 'belum dipilih',
              ...(newCustomerName
                ? { catatanPelanggan: 'Belum terdaftar; di form bisa langsung ditambah' }
                : {}),
              perihal: draft.subject,
              jumlahItem: draft.items.length,
              subtotal: formatRupiah(totals.subtotal),
              pajak: taxMode === 'none' ? 'Tanpa PPN' : formatRupiah(totals.tax),
              total: formatRupiah(totals.total),
              ...(unpriced.length ? { hargaBelumDiisi: unpriced } : {}),
              terisiOtomatis:
                'Tanggal, masa berlaku dan syarat & ketentuan dari pengaturan usaha; Up. dari kontak pelanggan',
              berlakuSampai: input.berlakuHari
                ? addDays(String(defaults.issueDate), input.berlakuHari)
                : defaults.validUntil,
            },
          }
        },
      }),
  },

  daftar_leads: {
    needs: ['leads.view'],
    make: (get) =>
      tool({
        description:
          'Daftar leads (calon pekerjaan sebelum jadi penawaran) dengan tahap, sumber, perkiraan nilai dan tanggal follow up.',
        inputSchema: z.object({
          tampilan: z.enum(['aktif', 'selesai', 'semua']).default('aktif'),
          cari: search,
          maks: max,
        }),
        execute: async ({ tampilan, cari, maks }) => {
          const view = { aktif: 'open', selesai: 'closed', semua: 'all' }[tampilan]
          const body = await get(`/api/leads?view=${view}`)
          if (body.error) return body
          return listed(matching(rowsOf(body), cari), maks, (r) => `/leads/${r.id}`)
        },
      }),
  },

  daftar_pembelian: {
    needs: ['purchases.view'],
    make: (get) =>
      tool({
        description:
          'Daftar pembelian (PO) ke vendor: yang masih berjalan (belum diterima semua), yang belum dibayar, atau semuanya.',
        inputSchema: z.object({
          tampilan: z.enum(['berjalan', 'belum_dibayar', 'semua']).default('berjalan'),
          cari: search,
          maks: max,
        }),
        execute: async ({ tampilan, cari, maks }) => {
          const view = { berjalan: 'open', belum_dibayar: 'payable', semua: 'all' }[tampilan]
          const body = await get(`/api/purchases?view=${view}`)
          if (body.error) return body
          return listed(matching(rowsOf(body), cari), maks, (r) => `/pembelian/${r.id}`)
        },
      }),
  },

  stok_material: {
    needs: ['stock.view'],
    make: (get) =>
      tool({
        description:
          'Stok material di gudang: saldo, satuan, stok minimum, lokasi, dan apakah menipis (low).',
        inputSchema: z.object({
          hanyaMenipis: z.boolean().default(false).describe('Hanya yang di bawah stok minimum'),
          cari: search,
          maks: max,
        }),
        execute: async ({ hanyaMenipis, cari, maks }) => {
          const body = await get('/api/stock')
          if (body.error) return body
          let rows = rowsOf(body)
          if (hanyaMenipis) rows = rows.filter((r) => r.low)
          return {
            jumlahMenipis: body.low,
            nilaiStok: tidy(body.value),
            ...listed(matching(rows, cari), maks, (r) => `/stok/${r.id}`),
          }
        },
      }),
  },

  daftar_aset: {
    needs: ['assets.view'],
    make: (get) =>
      tool({
        description:
          'Aset dan alat (mesin, kendaraan, peralatan): lokasi sekarang, jadwal servis/perpanjangan dan yang sudah jatuh tempo.',
        inputSchema: z.object({ cari: search, maks: max }),
        execute: async ({ cari, maks }) => {
          const body = await get('/api/assets')
          if (body.error) return body
          return listed(matching(rowsOf(body), cari), maks, (r) => `/aset/${r.id}`)
        },
      }),
  },

  cari_pelanggan: {
    needs: ['customers.view'],
    make: (get) =>
      tool({
        description: 'Cari data pelanggan: nama, kontak, telepon, email, alamat, NPWP.',
        inputSchema: z.object({ cari: search, maks: max }),
        execute: async ({ cari, maks }) => {
          const body = await get('/api/customers')
          if (body.error) return body
          return listed(matching(rowsOf(body), cari), maks, () => '/pelanggan')
        },
      }),
  },

  cari_vendor: {
    needs: ['vendors.view'],
    make: (get) =>
      tool({
        description:
          'Cari data vendor/supplier/subkon: nama, kontak, dan berapa yang sudah dibayar.',
        inputSchema: z.object({ cari: search, maks: max }),
        execute: async ({ cari, maks }) => {
          const body = await get('/api/vendors')
          if (body.error) return body
          return listed(matching(rowsOf(body), cari), maks, () => '/vendor')
        },
      }),
  },
}

/** The tools the member may use, in a fixed order so the prompt cache holds. */
export function assistantTools(get: ApiGet, roles: readonly string[]) {
  const holds = (p: Permission) => can(roles, p)
  const tools: Record<string, Tool> = {}
  for (const [name, entry] of Object.entries(entries)) {
    if (entry.needs && !entry.needs.some(holds)) continue
    tools[name] = entry.make(get, { can: holds })
  }
  return tools
}
