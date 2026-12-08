import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { eq } from 'drizzle-orm'
import { DomainError } from './errors'
import type { FileKind } from './uploads'

const { files } = schema

type NewFile = {
  id: string
  kind: FileKind
  name: string
  contentType: string
  size: number
  storageKey: string
  createdBy: string
}

export async function recordFile(tx: Tx, file: NewFile) {
  const [row] = await tx.insert(files).values(file).returning(fileColumns)
  if (!row) throw new Error('recordFile: insert returned no row')
  return row
}

const fileColumns = {
  id: files.id,
  kind: files.kind,
  name: files.name,
  contentType: files.contentType,
  size: files.size,
  createdAt: files.createdAt,
}

/** A file of the current tenant, with where its bytes are stored. */
export async function getFile(tx: Tx, id: string) {
  const [file] = await tx
    .select({ ...fileColumns, storageKey: files.storageKey })
    .from(files)
    .where(eq(files.id, id))
  if (!file) throw new DomainError('not_found', 'File tidak ditemukan')
  return file
}

/** Public details of a file, or null. Used to show what a document links to. */
export async function fileSummary(tx: Tx, id: string | null) {
  if (!id) return null
  const [file] = await tx.select(fileColumns).from(files).where(eq(files.id, id))
  return file ?? null
}

/** Refuses a file that isn't this tenant's or isn't meant for this use. */
export async function assertFileKind(tx: Tx, id: string | null | undefined, kind: FileKind) {
  if (!id) return
  const [file] = await tx.select({ kind: files.kind }).from(files).where(eq(files.id, id))
  if (!file || file.kind !== kind) {
    throw new DomainError('invalid_input', 'File tidak ditemukan. Unggah ulang filenya.')
  }
}
