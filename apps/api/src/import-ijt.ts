// Moves the old IJT app's data into a Fabrikasi tenant (PRD: IJT as tenant #1).
//
//   pnpm --filter @fabrikasi/api import-ijt --source <postgres url> --tenant <id or slug>
//     [--logo <png or jpg>] [--commit]
//
// The source is only read. Without --commit it is a trial run: everything is
// written and reconciled inside a transaction, the report is printed, and the
// transaction is rolled back. The tenant must exist (the owner signs up first)
// and still be empty.
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { parseArgs } from 'node:util'
import { formatRupiah } from '@fabrikasi/core/money'
import { fileExtension, sniffType, uploadProblem } from '@fabrikasi/core/uploads'
import { createDb } from '@fabrikasi/db'
import { env } from './env'
import { ImportError, type ImportPlan, planIjtImport } from './ijt-import/plan'
import { readIjtSnapshot } from './ijt-import/source'
import { assertFreshTenant, findTenant, type StoredFile, writeIjtImport } from './ijt-import/write'
import { storage } from './storage'

const { values: args } = parseArgs({
  options: {
    source: { type: 'string' },
    tenant: { type: 'string' },
    logo: { type: 'string' },
    commit: { type: 'boolean', default: false },
  },
})
if (!args.source || !args.tenant) {
  console.error(
    'Usage: import-ijt --source <postgres url> --tenant <id or slug> [--logo <file>] [--commit]',
  )
  process.exit(1)
}
if (!env.DATABASE_URL_ADMIN) throw new Error('DATABASE_URL_ADMIN is required')

function printPlan(plan: ImportPlan) {
  const adjustments = plan.cash.entries.filter((e) => e.adjustment).length
  console.log(`\nData dari aplikasi IJT${plan.companyName ? ` (${plan.companyName})` : ''}:`)
  console.log(`  Customer          ${plan.customers.length}`)
  console.log(`  Vendor            ${plan.vendors.length}`)
  console.log(`  Penawaran         ${plan.quotes.length}`)
  console.log(`  Invoice           ${plan.invoices.length}`)
  const fromIjt = plan.payments.filter((p) => p.receiptFrom === 'ijt').length
  console.log(`  Pembayaran        ${plan.payments.length} (${fromIjt} dengan kwitansi lama)`)
  console.log(
    `  Buku kas          ${plan.expected.cashEntries} transaksi${adjustments ? ` + ${adjustments} penyesuaian saldo` : ''}, saldo awal ${formatRupiah(plan.cash.openingBalance)}, saldo akhir ${formatRupiah(plan.cash.closingBalance)}`,
  )
  const docLabel = { quote: 'penawaran', invoice: 'invoice', receipt: 'kwitansi' }
  for (const f of plan.numberFormats) {
    console.log(
      `  No. ${docLabel[f.docType].padEnd(13)} ${f.format}, lanjut setelah no. urut ${f.lastValue}`,
    )
  }
  if (plan.notes.length > 0) {
    console.log('\nCatatan:')
    for (const note of plan.notes) console.log(`  - ${note}`)
  }
  if (plan.leftBehind.length > 0) {
    console.log('\nTidak dibawa:')
    for (const l of plan.leftBehind) console.log(`  - ${l.what} (${l.count}): ${l.why}`)
  }
}

async function storeFile(
  tenantId: string,
  kind: StoredFile['kind'],
  bytes: Uint8Array,
  name: string,
): Promise<StoredFile> {
  const type = sniffType(bytes)
  const problem = uploadProblem(kind, { type: type ?? '', size: bytes.length })
  if (problem || !type) throw new ImportError(`${name}: ${problem ?? 'format tidak dikenali'}`)
  const id = randomUUID()
  const storageKey = `${tenantId}/${id}${fileExtension[type] ?? ''}`
  await storage.put(storageKey, new Uint8Array(bytes), type)
  return { id, kind, name, contentType: type, size: bytes.length, storageKey }
}

const db = createDb(env.DATABASE_URL_ADMIN)
const stored: StoredFile[] = []
try {
  console.log('Membaca database IJT (read-only)…')
  const plan = planIjtImport(await readIjtSnapshot(args.source))
  printPlan(plan)

  const tenant = await findTenant(db, args.tenant)
  await assertFreshTenant(db, tenant.id)
  if (args.commit) {
    if (plan.signature) {
      const ext = plan.signature.contentType === 'image/png' ? 'png' : 'jpg'
      stored.push(
        await storeFile(tenant.id, 'signature', plan.signature.bytes, `tanda-tangan-ijt.${ext}`),
      )
    }
    if (args.logo) {
      stored.push(
        await storeFile(tenant.id, 'logo', await readFile(args.logo), basename(args.logo)),
      )
    }
  }

  const result = await writeIjtImport(db, tenant.id, plan, { commit: args.commit, stored })
  console.log(
    `\nRekonsiliasi ke tenant "${result.tenant.name}" (${result.tenant.slug ?? result.tenant.id}):`,
  )
  for (const c of result.checks) {
    console.log(`  ${c.ok ? '✓' : '✗'} ${c.label.padEnd(22)} ${c.actual}`)
  }
  if (result.settingsFilled.length > 0) {
    console.log(`\nPengaturan yang diisi dari IJT: ${result.settingsFilled.join(', ')}`)
  }
  if (!args.commit) {
    const files = [plan.signature ? 'tanda tangan' : null, args.logo ? 'logo' : null].filter(
      Boolean,
    )
    if (files.length > 0) console.log(`Akan diunggah saat --commit: ${files.join(' dan ')}`)
  } else if (result.filesAttached.length > 0) {
    console.log(`File terpasang di Pengaturan: ${result.filesAttached.join(', ')}`)
  }
  if (plan.team.length > 0) {
    console.log(
      '\nPengguna di aplikasi lama (undang lewat Pengaturan → Pengguna kalau masih perlu akses):',
    )
    for (const u of plan.team) {
      console.log(`  - ${u.name} <${u.email}> ${u.role}${u.active ? '' : ' (nonaktif)'}`)
    }
  }
  console.log(
    args.commit
      ? '\nSelesai: data IJT sudah tersimpan.'
      : '\nUji coba selesai, tidak ada yang disimpan. Jalankan lagi dengan --commit untuk menyimpan.',
  )
} catch (error) {
  await Promise.all(stored.map((f) => storage.remove(f.storageKey).catch(() => {})))
  if (error instanceof ImportError) {
    console.error(`\nGagal: ${error.message}`)
    process.exitCode = 1
  } else throw error
} finally {
  await db.$client.end()
}
