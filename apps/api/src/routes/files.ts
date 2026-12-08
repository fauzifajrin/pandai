import { randomUUID } from 'node:crypto'
import {
  type FileKind,
  fileExtension,
  fileKinds,
  getFile,
  maxUploadBytes,
  recordFile,
  sniffType,
  uploadProblem,
} from '@fabrikasi/core'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { requireTenant } from '../middleware/tenant'
import { type Bytes, storage } from '../storage'
import type { AppEnv } from '../types'

const uploadForm = z.object({
  file: z.instanceof(File, { message: 'Pilih file' }),
  kind: z.enum(fileKinds),
})

/** Serves a stored file. Files never change, so they can be cached for good. */
export function fileResponse(
  file: { name: string; contentType: string },
  body: Bytes,
  cache: 'private' | 'public' = 'private',
) {
  return new Response(body, {
    headers: {
      'content-type': file.contentType,
      'content-length': String(body.byteLength),
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'cache-control': `${cache}, max-age=31536000, immutable`,
      'x-content-type-options': 'nosniff',
    },
  })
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
    const body = await storage.get(file.storageKey)
    if (!body) return c.json({ error: 'not_found', message: 'File tidak ditemukan' }, 404)
    return fileResponse(file, body)
  })
