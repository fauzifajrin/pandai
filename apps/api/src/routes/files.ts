import { randomUUID } from 'node:crypto'
import {
  assertStorageFor,
  type FileKind,
  fileExtension,
  fileKinds,
  getFile,
  maxUploadBytes,
  recordFile,
  sniffType,
  uploadProblem,
} from '@fabrikasi/core'
import type { Permission } from '@fabrikasi/core/permissions'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { allowed, requireTenant } from '../middleware/tenant'
import { type Bytes, storage } from '../storage'
import type { AppEnv } from '../types'

const uploadForm = z.object({
  file: z.instanceof(File, { message: 'Pilih file' }),
  kind: z.enum(fileKinds),
})

/** Who may upload each kind of file. */
const uploadPermission: Record<FileKind, Permission> = {
  logo: 'settings.edit',
  signature: 'settings.edit',
  stamp: 'settings.edit',
  po: 'projects.edit',
  receipt: 'cash.record',
  withholding_slip: 'invoices.edit',
  signed_document: 'documents.edit',
  // Site photos and similar, added while working on a project.
  attachment: 'projects.progress',
  website: 'settings.edit',
}

/** Kinds that show money, so only some roles may open them. Any of the permissions will do. */
const readPermissions: Partial<Record<FileKind, Permission[]>> = {
  po: ['projects.value'],
  receipt: ['cash.view', 'cash.record'],
  withholding_slip: ['invoices.view'],
}

const forbidden = { error: 'forbidden' as const, message: 'Peranmu tidak punya akses untuk ini' }

/**
 * Serves a stored file. Files never change, so they can be cached for good.
 * Honours a single byte range (`range` header), which Safari needs to play video.
 */
export function fileResponse(
  file: { name: string; contentType: string },
  body: Bytes,
  cache: 'private' | 'public' = 'private',
  range?: string | null,
) {
  const headers: Record<string, string> = {
    'content-type': file.contentType,
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'cache-control': `${cache}, max-age=31536000, immutable`,
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
  }
  const size = body.byteLength
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
  if (match && (match[1] || match[2])) {
    let start: number
    let end: number
    if (match[1]) {
      start = Number(match[1])
      end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
    } else {
      // "bytes=-500": the last 500 bytes.
      start = Math.max(0, size - Number(match[2]))
      end = size - 1
    }
    if (start > end || start >= size) {
      return new Response(null, {
        status: 416,
        headers: { ...headers, 'content-range': `bytes */${size}` },
      })
    }
    return new Response(body.slice(start, end + 1), {
      status: 206,
      headers: {
        ...headers,
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${size}`,
      },
    })
  }
  return new Response(body, { headers: { ...headers, 'content-length': String(size) } })
}

export const files = new Hono<AppEnv>()
  .use(requireTenant)
  .post(
    '/',
    bodyLimit({
      maxSize: maxUploadBytes + 64 * 1024,
      onError: (c) => c.json({ error: 'too_large', message: 'File terlalu besar' }, 413),
    }),
    zValidator('form', uploadForm),
    async (c) => {
      const { file, kind } = c.req.valid('form')
      if (!allowed(c, uploadPermission[kind])) return c.json(forbidden, 403)
      const bytes = new Uint8Array(await file.arrayBuffer())
      // Trust the content, not the name or the browser's type.
      const type = sniffType(bytes)
      const problem = uploadProblem(kind as FileKind, {
        type: type ?? file.type,
        size: bytes.length,
      })
      if (problem || !type) {
        return c.json(
          { error: 'invalid_file', message: problem ?? 'Format file tidak dikenali' },
          422,
        )
      }

      await assertStorageFor(c.var.tx, bytes.length)
      const id = randomUUID()
      const storageKey = `${c.var.tenantId}/${id}${fileExtension[type] ?? ''}`
      await storage.put(storageKey, bytes, type)
      const record = await recordFile(c.var.tx, {
        id,
        kind,
        name: file.name.slice(0, 200) || `file${fileExtension[type] ?? ''}`,
        contentType: type,
        size: bytes.length,
        storageKey,
        createdBy: c.var.user.id,
      })
      return c.json(record, 201)
    },
  )
  .get('/:id', zValidator('param', z.object({ id: z.uuid() })), async (c) => {
    const file = await getFile(c.var.tx, c.req.valid('param').id)
    const needs = readPermissions[file.kind]
    if (needs && !needs.some((p) => allowed(c, p))) return c.json(forbidden, 403)
    const body = await storage.get(file.storageKey)
    if (!body) return c.json({ error: 'not_found', message: 'File tidak ditemukan' }, 404)
    return fileResponse(file, body, 'private', c.req.header('range'))
  })
