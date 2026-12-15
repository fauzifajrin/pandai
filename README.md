<img src="apps/web/public/icon.svg" width="64" height="64" alt="">

# Pandai

Aplikasi SaaS multi-tenant untuk bengkel fabrikasi logam dan kontraktor baja: dari leads, estimasi HPP, penawaran, proyek, surat jalan dan BAST, invoice, sampai kas, pembelian, stok, dan laporan, dalam satu tempat. Satu instalasi melayani banyak usaha; data tiap usaha terisolasi di level database.

## Fitur

| Modul | Isi |
| --- | --- |
| Dashboard | Kas hari ini, piutang, jatuh tempo, proyek aktif, tren kas dan penawaran, laba per proyek, checklist setup |
| Laporan | Bulan/kuartal/tahun berjalan dibanding periode lalu: penjualan, keuangan (grafik air terjun kas), proyek, dan daftar celah yang bisa ditutup |
| Leads | Calon pelanggan per tahap, tanggal follow up, lanjut jadi penawaran |
| Estimasi HPP | Hitung material (kg/batang/lembar), jasa, dan overhead dari katalog dan template |
| Penawaran | Nomor otomatis per periode, revisi, PDF (template Klasik dan lainnya), link publik untuk disetujui pelanggan, kirim via email/WhatsApp |
| Proyek | Dari penawaran yang disetujui, termin pembayaran, retensi, tahap pengerjaan, update lapangan dengan foto |
| Surat jalan & BAST | Dokumen pengiriman dan serah terima, syarat termin yang butuh BAST |
| Invoice | Per termin, retensi, PPN (termasuk DPP nilai lain), PPh 23/4(2), pembayaran dan kwitansi, umur piutang, pengingat, ekspor faktur pajak ke Coretax |
| Pembelian & stok | PO ke vendor, penerimaan barang, pembayaran, stok material dan pemakaian per proyek |
| Aset & alat | Lokasi, perpindahan, kondisi, servis |
| Kas & biaya | Banyak akun kas/bank, kategori, transfer, impor Excel, biaya per proyek, ekspor jurnal ke software akuntansi |
| Website | Halaman profil usaha publik dengan form permintaan penawaran yang masuk sebagai leads |
| Tanya (asisten AI) | Menjawab pertanyaan tentang data usaha dan cara pakai aplikasi, menyiapkan draft penawaran dari kalimat biasa |
| Tim & langganan | Undang anggota per peran, 2FA, paket langganan dengan trial, pembayaran via Xendit atau transfer, panel admin platform |

## Stack

| Layer | Pilihan |
| --- | --- |
| Frontend | Vite + React 19 + TypeScript, TanStack Router + Query, Tailwind 4, react-hook-form, PWA |
| Backend | Hono di Node.js; tipe request/response nyambung ke frontend lewat Hono RPC |
| Database | PostgreSQL 17 + Row-Level Security, Drizzle ORM |
| Auth | Better Auth + plugin organization (organization = tenant) dan two-factor |
| Job | pg-boss (antrian di Postgres) untuk pengingat, email, dan tugas terjadwal |
| AI | AI SDK; model bisa Anthropic, OpenAI, Google, atau API yang kompatibel OpenAI |
| Tooling | pnpm workspace, Biome, Vitest, Docker |

## Struktur

```
apps/
  web/        React SPA: halaman, komponen UI, PWA
  api/        Hono API + worker; di production juga menyajikan build web
packages/
  core/       Logika bisnis (uang, pajak, penomoran, aturan dokumen, laporan), dipakai API, worker, dan test
  db/         Schema Drizzle, migrasi SQL, helper tenant (withTenant)
deploy/       Docker Compose production, script deploy dan backup
docker/       Init Postgres untuk development
```

`packages/core` punya beberapa entry yang aman dipakai di browser, misalnya `@fabrikasi/core/schemas` (zod), `@fabrikasi/core/money`, `@fabrikasi/core/permissions`, dan `@fabrikasi/core/plans`. Entry utama `@fabrikasi/core` mengimpor database, jadi hanya untuk server. (Nama paket `@fabrikasi/*` adalah nama internal dari sebelum produk bernama Pandai.)

## Setup lokal

Butuh Node 22.12+, pnpm 11, dan Docker.

```bash
pnpm install
cp .env.example .env
pnpm db:up          # Postgres dev di 127.0.0.1:5435, sekalian bikin role app_user
pnpm db:migrate
pnpm dev            # web: http://localhost:5173, API: http://localhost:8787
```

Buka http://localhost:5173, daftar akun, isi nama usaha, lalu ikuti checklist **Siapkan usahamu** di dashboard.

| Perintah | Fungsi |
| --- | --- |
| `pnpm dev` | API (tsx watch) + web (Vite); `/api` di-proxy ke API |
| `pnpm worker` | Jalankan job worker (pengingat, email, tugas terjadwal) |
| `pnpm test` | Unit test + test API dan isolasi tenant (butuh Postgres jalan) |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Cek tipe, lint, dan format |
| `pnpm build` | Build web untuk production |
| `pnpm db:generate` | Buat migrasi dari perubahan schema |
| `pnpm db:studio` | Drizzle Studio |

## Environment

Semua variabel ada di [`.env.example`](.env.example) beserta penjelasannya. Untuk production pakai [`deploy/env.production.example`](deploy/env.production.example).

| Variabel | Wajib | Fungsi |
| --- | --- | --- |
| `DATABASE_URL` | ya | Koneksi runtime sebagai `app_user` (kena RLS) |
| `DATABASE_URL_ADMIN` | ya | Koneksi pemilik database, hanya untuk migrasi dan pg-boss |
| `BETTER_AUTH_SECRET` | ya | Minimal 32 karakter acak (`openssl rand -base64 32`) |
| `BETTER_AUTH_URL` | ya | Origin publik yang dibuka browser |
| `PORT` | | Port API (default 8787) |
| `STORAGE_DRIVER`, `FILE_DIR` | | Simpan upload di disk (`local`) atau S3-compatible (`s3` + `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) |
| `RESEND_API_KEY`, `EMAIL_FROM` | | Email lewat Resend. Kosong: penawaran dikirim via WhatsApp saja. `EMAIL_TRANSPORT=log` mencetak email ke console |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | | Tombol "Masuk dengan Google" |
| `XENDIT_SECRET_KEY`, `XENDIT_CALLBACK_TOKEN` | | Pembayaran langganan via Xendit. Kosong: transfer bank dikonfirmasi admin platform (`BILLING_TRANSFER_INFO`) |
| `AI_CHAT_MODEL` + kunci provider | | Asisten Tanya. `provider:model` dengan `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, atau `AI_COMPATIBLE_BASE_URL` + `AI_COMPATIBLE_API_KEY` + `AI_COMPATIBLE_LABEL` |
| `HOME_SITE` | | Slug usaha yang website-nya tampil di `/` (untuk semua, termasuk yang login; dashboard aplikasi ada di `/dashboard`) |
| `WEB_DIST`, `ASSET_ARCHIVE` | | Production saja, sudah diset oleh image Docker |

## Aturan multi-tenant

Semua tenant berbagi satu database. Isolasi dijaga oleh Postgres, bukan oleh filter di kode:

- API terhubung sebagai `app_user`, role tanpa superuser dan tanpa `BYPASSRLS`. Migrasi dan pg-boss memakai role pemilik (`DATABASE_URL_ADMIN`).
- Middleware `requireTenant` membuka satu transaksi per request dan men-set `app.tenant_id` dari tenant aktif di session. Kalau handler error, transaksinya di-rollback.
- Tanpa tenant di-set, query ke tabel bisnis mengembalikan nol baris.
- Tenant aktif disimpan per session, jadi berlaku di semua tab. Setiap request dari web menyebut tenant yang tampil di tab itu (header `x-tenant`); kalau sudah diganti di tab lain, API menolak dengan `409 tenant_changed` dan tab itu dimuat ulang.

Menambah tabel bisnis baru:

```ts
export const quotes = pgTable(
  'quotes',
  { id: uuid('id').primaryKey().defaultRandom(), tenantId: tenantId(), ...timestamps() },
  (t) => [index('quotes_tenant_id_idx').on(t.tenantId), tenantIsolation('quotes')],
)
```

`tenantId()` otomatis terisi dari transaksi, dan `tenantIsolation()` membuat policy RLS. Grant untuk `app_user` ikut otomatis lewat default privileges. Setiap tabel baru wajib punya test isolasi seperti `packages/db/test/rls.test.ts`.

Di worker, handler yang menyentuh data tenant wajib memakai `withTenant(db, job.data.tenantId, ...)`.

## Peran dan izin

Peran anggota (Pemilik, Admin, Keuangan, Estimator, Lapangan, Viewer) dipetakan ke izin di `packages/core/src/permissions.ts`, satu sumber untuk API dan web:

- API menolak dengan 403 lewat `requirePermission('quotes.edit')` atau `allowed(c, ...)`. Ini yang benar-benar menjaga data.
- Web memakai `useCan()` dan `requireCan()` (`apps/web/src/lib/me.ts`) hanya untuk menyembunyikan menu dan tombol.
- Peran Lapangan tidak melihat uang: nilai kontrak, termin, penawaran dan file PO dibuang di API (`hideProjectValue`).
- Better Auth hanya perlu tahu nama perannya (`packages/core/src/auth-access.ts`) supaya undangan dan ganti peran menerima peran baru.

Menambah modul baru: tambah izinnya di `permissions`, beri ke peran yang sesuai, lalu pasang di route API dan menu.

## Paket langganan

Paket (Starter, Pro, Bisnis), batas (pengguna, proyek aktif, penyimpanan), fitur per paket, dan siklus langganan (trial, aktif, masa tenggang, baca saja) ada di `packages/core/src/plans.ts`. Setiap akun mendapat satu trial, di usaha pertamanya. Admin platform mengelola tenant, pembayaran transfer, dan model asisten di `/admin`.

## Deploy

Satu image untuk API (sekaligus menyajikan build web) dan worker. Production jalan di satu server lewat `deploy/docker-compose.prod.yml`: Postgres 17, API, dan worker.

1. Salin `deploy/env.production.example` ke `~/fabrikasi-prod/.env` (di luar repo, `chmod 600`), lalu isi password database, `BETTER_AUTH_SECRET`, dan `BETTER_AUTH_URL`.
2. Commit, backup, lalu deploy:

   ```bash
   deploy/backup.sh
   deploy/deploy.sh
   ```

   `deploy.sh` build image `fabrikasi:<commit>`, menyimpan file build web rilis lama dan baru di `~/fabrikasi-prod/web-assets` (30 hari, supaya tab yang dibuka sebelum deploy tetap jalan), menyalakan Postgres, menjalankan migrasi, lalu (re)start API dan worker sampai health check lolos.

Yang perlu diketahui:

- API listen di `127.0.0.1:8795` dan Postgres di `127.0.0.1:5436`, hanya dari server itu sendiri. Akses publik lewat reverse proxy atau Cloudflare Tunnel ke port API.
- Role `app_user` dibuat sekali saat database pertama kali dibuat (`deploy/postgres-init`), dengan password dari env file.
- File upload disimpan di volume `fabrikasi-prod_files` (`/data/files` di container), atau di S3-compatible storage.
- `deploy/backup.sh` (jalankan lewat cron harian) menyimpan dump database dan arsip file upload di `~/fabrikasi-prod/backups`, 14 hari terakhir. Salin juga ke tempat lain.
- Tanpa `RESEND_API_KEY`, email tidak terkirim. Undangan tetap jalan lewat link yang disalin atau dikirim via WhatsApp.

## Migrasi dari aplikasi IJT lama

`import-ijt` memindahkan data aplikasi IJT lama (customer, vendor, penawaran, invoice, pembayaran, buku kas, data perusahaan, tanda tangan, dan nomor dokumen yang lanjut dari urutan lama) ke satu tenant yang masih kosong. Database sumber hanya dibaca, dalam satu transaksi read-only, dan tidak ada yang disimpan kalau satu angka rekonsiliasi saja tidak cocok.

```bash
# uji coba: tulis, rekonsiliasi, cetak laporan, lalu batalkan
pnpm --filter @fabrikasi/api import-ijt --source "<url postgres sumber>" --tenant <slug atau id tenant> --logo logo.png
# setelah laporannya dicek
pnpm --filter @fabrikasi/api import-ijt --source "<url postgres sumber>" --tenant <slug> --logo logo.png --commit
```

Di production, jalankan dari image yang sedang dipakai (`docker run ... fabrikasi:<commit> node --import tsx src/import-ijt.ts ...`) dengan volume file production, supaya logo dan tanda tangan ikut tersimpan.
