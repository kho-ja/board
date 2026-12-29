import { writeFile } from 'node:fs/promises'
import { boardFolder } from './paths.server'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { boundedBody, maxBytes, previewType, readStoredFile, storeFile, ticket, validTicket } from './storage.server'

it('isolates identical names by board and deduplicates identical bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-storage-'))
  vi.stubEnv('BOARD_FILE_DIR', root)
  try {
    const bytes = Buffer.from('hello')
    const [a, b] = await Promise.all([storeFile('a', bytes), storeFile('a', bytes)])
    expect(a).toEqual(b)
    expect(a.sha256).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
    expect(await readStoredFile('a', a.storageKey)).toEqual(bytes)
    await writeFile(join(root, boardFolder('a'), a.storageKey), 'damaged')
    expect(await readStoredFile('a', a.storageKey)).toBeNull()
    await storeFile('a', bytes)
    expect(await readStoredFile('a', a.storageKey)).toEqual(bytes)
    expect(await readStoredFile('b', a.storageKey)).toBeNull()
    expect(await readStoredFile('a', '../secret')).toBeNull()
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})

it('rejects expired, altered, wrong-user and wrong-method URLs', () => {
  const url = ticket(new URLSearchParams({ board: 'a' }), 'owner', 'PUT')
  const params = new URL(url, 'https://example.org').searchParams
  expect(validTicket(params, 'owner', 'PUT')).toBe(true)
  expect(validTicket(params, 'owner', 'GET')).toBe(false)
  expect(validTicket(params, 'other', 'PUT')).toBe(false)
  const changed = new URLSearchParams(params)
  changed.set('board', 'b')
  expect(validTicket(changed, 'owner', 'PUT')).toBe(false)
  vi.useFakeTimers()
  try {
    vi.advanceTimersByTime(301000)
    expect(validTicket(params, 'owner', 'PUT')).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it('does not render HTML or SVG as active content', () => {
  expect(previewType(Buffer.from('<svg onload="alert(1)"/>'))).toBe('application/octet-stream')
  expect(previewType(Buffer.from('<html>'))).toBe('application/octet-stream')
  expect(previewType(Buffer.from('%PDF-1.7'))).toBe('application/pdf')
  expect(previewType(Buffer.from('89504e470d0a1a0a', 'hex'))).toBe('image/png')
})

it('limits streamed uploads even without a length header', async () => {
  const request = new Request('https://example.org', { method: 'PUT', body: new Uint8Array(maxBytes + 1) })
  expect(await boundedBody(request)).toBeNull()
})
