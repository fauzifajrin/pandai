// Bytes of uploaded files. The database keeps the record (`files`); this only
// stores and returns content by key. Keys start with the tenant id.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { AwsClient } from 'aws4fetch'
import { env } from './env'

/** Bytes backed by a plain ArrayBuffer, usable as a fetch/Response body. */
export type Bytes = Uint8Array<ArrayBuffer>

export interface Storage {
  put(key: string, body: Bytes, contentType: string): Promise<void>
  /** The stored bytes, or null when the key doesn't exist. */
  get(key: string): Promise<Bytes | null>
  /** Removes the bytes; a missing key is not an error. */
  remove(key: string): Promise<void>
}

/** Files in a directory: fine for a single server with a persistent volume. */
export function localStorage(root: string): Storage {
  const base = resolve(root)
  const pathOf = (key: string) => {
    const path = resolve(base, key)
    if (!path.startsWith(base + sep)) throw new Error(`storage: bad key ${key}`)
    return path
  }
  return {
    async put(key, body) {
      const path = pathOf(key)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, body, { flag: 'wx' })
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(pathOf(key)))
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw err
      }
    },
    async remove(key) {
      await rm(pathOf(key), { force: true })
    },
  }
}

/** S3-compatible object storage (Cloudflare R2, MinIO), path-style URLs. */
export function s3Storage(config: {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}): Storage {
  const aws = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: 's3',
  })
  const url = (key: string) =>
    `${config.endpoint.replace(/\/$/, '')}/${config.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
  return {
    async put(key, body, contentType) {
      const res = await aws.fetch(url(key), {
        method: 'PUT',
        body,
        headers: { 'content-type': contentType },
      })
      if (!res.ok) throw new Error(`storage: PUT ${key} failed (${res.status})`)
    },
    async get(key) {
      const res = await aws.fetch(url(key))
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`storage: GET ${key} failed (${res.status})`)
      return new Uint8Array(await res.arrayBuffer())
    },
    async remove(key) {
      const res = await aws.fetch(url(key), { method: 'DELETE' })
      if (!res.ok && res.status !== 404) {
        throw new Error(`storage: DELETE ${key} failed (${res.status})`)
      }
    },
  }
}

function fromEnv(): Storage {
  if (env.STORAGE_DRIVER === 'local') return localStorage(env.FILE_DIR)
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error('STORAGE_DRIVER=s3 needs S3_ENDPOINT, S3_BUCKET and S3 credentials')
  }
  return s3Storage({
    endpoint: S3_ENDPOINT,
    bucket: S3_BUCKET,
    region: env.S3_REGION,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
  })
}

export const storage = fromEnv()
