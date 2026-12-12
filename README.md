<img src="apps/web/public/icon.svg" width="64" height="64" alt="">

# SaaS Fabrikasi

Aplikasi multi-tenant untuk bengkel fabrikasi logam: penawaran, proyek, invoice, dan kas dalam satu tempat. PRD: [PRD — SaaS Fabrikasi](https://claude.ai/artifact/KquWDt1JuR7h8Q1jmLbbJp).

## Stack

| Layer | Pilihan |
| --- | --- |
| Frontend | Vite + React 19 + TypeScript, TanStack Router + Query, Tailwind 4 + shadcn/ui, PWA |
| Backend | Hono di Node.js, tipe nyambung ke frontend lewat Hono RPC |
| Database | PostgreSQL 17 + Row-Level Security, Drizzle ORM |
| Auth | Better Auth + plugin organization (organization = tenant) |
| Job | pg-boss (antrian di Postgres) |
| Tooling | pnpm workspace, Biome, Vitest |

## Struktur

```
apps/
  web/        React SPA (halaman, komponen UI, token gaya "Premium bersih")
  api/        Hono API + worker; di production juga menyajikan build web
packages/
  core/       Logika bisnis (hitung uang, aturan dokumen), dipakai API, worker, dan test
  db/         Schema Drizzle, migrasi, helper tenant (withTenant)
```

`packages/core` punya dua entry yang aman dipakai di browser: `@fabrikasi/core/schemas` (zod) dan `@fabrikasi/core/money`. Entry utama `@fabrikasi/core` mengimpor database, jadi hanya untuk server.

## Setup lokal

Butuh Node 22.12+, pnpm 11, dan Docker.

```bash
pnpm install
cp .env.example .env
pnpm db:up          # Postgres dev di 127.0.0.1:5435, sekalian bikin role app_user
pnpm db:migrate
pnpm dev            # web: http://localhost:5173, API: http://localhost:8787
```

Buka http://localhost:5173, daftar akun, isi nama usaha, lalu coba menu Pelanggan.

| Perintah | Fungsi |
| --- | --- |
| `pnpm dev` | API (tsx watch) + web (Vite), `/api` di-proxy ke API |
| `pnpm worker` | Jalankan job worker |
| `pnpm test` | Unit test + test isolasi tenant (butuh Postgres jalan) |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Cek tipe, lint, dan format |
| `pnpm db:generate` | Buat migrasi dari perubahan schema |
| `pnpm db:studio` | Drizzle Studio |

## Aturan multi-tenant

Semua tenant berbagi satu database. Isolasi dijaga oleh Postgres, bukan oleh filter di kode:

- API terhubung sebagai `app_user`, role tanpa superuser dan tanpa `BYPASSRLS`. Migrasi dan pg-boss memakai role pemilik (`DATABASE_URL_ADMIN`).
- Middleware `requireTenant` membuka satu transaksi per request dan men-set `app.tenant_id` dari tenant aktif di session. Kalau handler error, transaksinya di-rollback.
- Tanpa tenant di-set, query ke tabel bisnis mengembalikan nol baris.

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
- Role Lapangan tidak melihat uang: nilai kontrak, termin, penawaran dan file PO dibuang di API (`hideProjectValue`).
- Better Auth hanya perlu tahu nama perannya (`packages/core/src/auth-access.ts`) supaya undangan dan ganti peran menerima peran baru.

Menambah modul baru: tambah izinnya di `permissions`, beri ke peran yang sesuai, lalu pasang di route API dan menu.

## Deploy

Satu image untuk API (sekaligus menyajikan build web) dan worker. Production jalan di satu server lewat `deploy/docker-compose.prod.yml`: Postgres 17, API, dan worker.

1. Salin `deploy/env.production.example` ke `~/fabrikasi-prod/.env` (di luar repo, `chmod 600`), lalu isi password database, `BETTER_AUTH_SECRET`, dan `BETTER_AUTH_URL`.
2. Commit, lalu jalankan:

   ```bash
   deploy/deploy.sh
   ```

   Script ini build image `fabrikasi:<commit>`, menyimpan file build web rilis yang sedang jalan dan rilis baru di `~/fabrikasi-prod/web-assets` (30 hari, supaya tab yang dibuka sebelum deploy tetap bisa membuka layar lain), menyalakan Postgres, menjalankan migrasi, lalu (re)start API dan worker sampai health check lolos. Deploy berikutnya cukup jalankan lagi.

Yang perlu diketahui:

- API listen di `127.0.0.1:8795` dan Postgres di `127.0.0.1:5436`, hanya dari server itu sendiri. Akses publik lewat reverse proxy atau Cloudflare Tunnel ke port API.
- Role `app_user` dibuat sekali saat database pertama kali dibuat (`deploy/postgres-init`), dengan password dari env file.
- File upload disimpan di volume `fabrikasi-prod_files` (`/data/files` di container). Untuk Cloudflare R2 atau MinIO, set `STORAGE_DRIVER=s3` dan variabel `S3_*` (lihat `.env.example`).
- Backup harian: `deploy/backup.sh` lewat cron menyimpan dump database dan arsip file upload di `~/fabrikasi-prod/backups`, 14 hari terakhir. Masih di disk yang sama dengan server, jadi salin juga ke tempat lain.
- Tanpa `RESEND_API_KEY`, email tidak terkirim. Undangan tetap jalan lewat link yang disalin atau dikirim via WhatsApp. Lupa password juga belum bisa direset sendiri tanpa email. Password bisa diganti di menu Akun saya (klik nama di pojok kanan atas).

## Migrasi data IJT (tenant #1)

`import-ijt` memindahkan data aplikasi IJT lama ke satu tenant: customer, vendor, penawaran, invoice, pembayaran (dengan nomor kwitansinya), buku kas, data perusahaan, tanda tangan, dan nomor dokumen yang lanjut dari urutan lama. Database IJT hanya dibaca, dalam satu transaksi read-only.

1. Owner IJT daftar di aplikasi dan membuat tenant-nya. Tenant harus masih kosong: belum ada customer, penawaran, invoice, atau transaksi kas.
2. Uji coba dulu. Semua data ditulis dan direkonsiliasi di dalam transaksi, laporannya dicetak, lalu transaksinya dibatalkan:

   ```bash
   pnpm --filter @fabrikasi/api import-ijt --source "<url postgres IJT>" --tenant <slug atau id tenant> --logo ijt-logo.png
   ```

3. Baca bagian **Catatan** dan **Tidak dibawa**, lalu jalankan lagi dengan `--commit`.

Di production (`deploy/`), jalankan dari image yang sedang dipakai supaya logo dan tanda tangan masuk ke volume file production:

```bash
set -a; . ~/fabrikasi-prod/.env; set +a
docker run --rm --network host --env-file ~/fabrikasi-prod/.env -e NODE_ENV=production \
  -e DATABASE_URL="postgres://app_user:$APP_USER_PASSWORD@127.0.0.1:5436/fabrikasi" \
  -e DATABASE_URL_ADMIN="postgres://fabrikasi:$POSTGRES_PASSWORD@127.0.0.1:5436/fabrikasi" \
  -v fabrikasi-prod_files:/data -v "$PWD/ijt-logo.png:/tmp/ijt-logo.png:ro" \
  fabrikasi:<commit> node --import tsx src/import-ijt.ts \
  --source "<url postgres IJT>" --tenant <slug> --logo /tmp/ijt-logo.png [--commit]
```

Kalau satu angka saja tidak cocok, tidak ada yang disimpan. Yang dicek: jumlah dan total penawaran, jumlah dan total invoice, total pembayaran, terbayar di invoice, serta saldo akhir buku kas yang harus sama dengan aplikasi lama. Yang perlu diketahui:

- Saldo setelah setiap baris buku kas sama dengan kolom saldo IJT. Kalau saldo lama loncat di antara dua file impor, selisihnya dicatat sebagai transaksi "Penyesuaian saldo" yang terlihat jelas di buku kas.
- Pembayaran invoice di IJT dicatat terpisah dari buku kasnya, jadi masuk ke akun arsip "Arsip pembayaran invoice IJT". Akun ini tidak dihitung di saldo dashboard maupun halaman Kas.
- Seluruh migrasi tercatat sebagai satu entri di Log aktivitas, bukan satu entri per baris.
- Biaya operasional IJT tidak dibawa karena setiap barisnya sudah ada di buku kas. Produk dan bahan baku juga tidak dibawa karena isinya data contoh. Faktur pajak, PO, dan leads masuk Fase 2.
