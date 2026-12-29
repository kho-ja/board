import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readdir, readFile, stat, writeFile, rename, rm, utimes } from 'node:fs/promises'
import { boardFolder, fileRoot } from './paths.server'
import { maxBytes } from './policy'
import { join } from 'node:path'

const secret = randomBytes(32)
export { maxBytes }
const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const directory = (board: string) => join(fileRoot(), boardFolder(board))

function sign(params: URLSearchParams, user: string, method: string) {
  return createHmac('sha256', secret).update(JSON.stringify([user, method, params.toString()])).digest()
}

export function ticket(params: URLSearchParams, user: string, method: string) {
  const query = new URLSearchParams(params)
  query.set('expires', String(Date.now() + 300_000))
  query.set('sig', sign(query, user, method).toString('hex'))
  return '/api/files?' + query
}

export function validTicket(params: URLSearchParams, user: string, method: string) {
  const query = new URLSearchParams(params)
  const signature = query.get('sig') ?? ''
  query.delete('sig')
  return /^[a-f0-9]{64}$/.test(signature) && Number(query.get('expires')) > Date.now()
    && timingSafeEqual(Buffer.from(signature, 'hex'), sign(query, user, method))
}

export function previewType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png'
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg'
  if (/^GIF8[79]a/.test(bytes.toString('latin1', 0, 6))) return 'image/gif'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  if (bytes.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf'
  return 'application/octet-stream'
}

export async function boundedBody(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  const parts: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(parts, size)
    size += value.length
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    parts.push(value)
  }
}

// Serialize quota checks and atomic publication per board on this local server.
const pending = new Map<string, Promise<void>>()
export async function storeFile(board: string, bytes: Buffer) {
  if (bytes.length > maxBytes) throw new RangeError('File exceeds 25 MiB')
  const dir = directory(board)
  const sha256 = digest(bytes)
  const path = join(dir, sha256)
  const write = (pending.get(dir) ?? Promise.resolve()).then(async () => {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const names = await readdir(dir)
    if (names.includes(sha256) && await readStoredFile(board, sha256)) {
      const now = new Date()
      await utimes(path, now, now)
      return
    }
    const others = names.filter(name => name !== sha256 && name !== sha256 + '.tmp')
    const sizes = await Promise.all(others.map(async name => (await stat(join(dir, name))).size))
    if (others.length >= 2000 || sizes.reduce((a, b) => a + b, bytes.length) > 1024 ** 3) {
      throw new RangeError('Board file quota reached')
    }
    const temp = path + '.tmp'
    try {
      await writeFile(temp, bytes, { mode: 0o600 })
      await rename(temp, path)
    } finally {
      await rm(temp, { force: true })
    }
  })
  const tail = write.catch(() => {})
  pending.set(dir, tail)
  try {
    await write
    return { storageKey: sha256, sha256, previewType: previewType(bytes) }
  } finally {
    if (pending.get(dir) === tail) pending.delete(dir)
  }
}

export async function readStoredFile(board: string, key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) return null
  const bytes = await readFile(join(directory(board), key)).catch(() => null)
  return bytes && digest(bytes) === key ? bytes : null
}
