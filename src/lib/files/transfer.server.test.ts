import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import { db } from '#/db/client'
import { blocks, boards, users, boardMembers } from '#/db/schema'
import { createBoard } from '#/lib/boards/queries.server'
import { getSessionUser } from '#/lib/auth/session.server'
import { ticket } from './storage.server'
import { handleFile } from './transfer.server'

vi.mock('#/lib/auth/session.server', () => ({ getSessionUser: vi.fn() }))

it.runIf(process.env.BOARD_DB_TEST === '1')('requires current access and a live file reference for signed transfers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'board-transfer-'))
  vi.stubEnv('BOARD_FILE_DIR', root)
  const id = crypto.randomUUID()
  const email = id + '@example.invalid'
  const request = (path: string, options?: RequestInit) => new Request(new URL(path, 'http://localhost'), options)
  try {
    await db.insert(users).values({ id, email, passwordHash: 'test' })
    const board = await createBoard(id, 'File transfer test')
    try {
      const params = new URLSearchParams({ board: board.id })
      const url = ticket(params, id, 'PUT')
      const upload = () => handleFile(request(url, { method: 'PUT', body: '<html>original</html>' }))
      vi.mocked(getSessionUser).mockResolvedValue(null)
      expect((await upload()).status).toBe(403)
      vi.mocked(getSessionUser).mockResolvedValue({ id, email, name: null })
      const stored = await (await upload()).json()
      params.set('key', stored.storageKey)
      params.set('preview', '1')
      const redirect = await handleFile(request('/api/files?' + params))
      const read = () => handleFile(request(redirect.headers.get('location')!))
      expect((await read()).status).toBe(404)
      const block = {
        id: crypto.randomUUID(), boardId: board.id, kind: 'file',
        data: { kind: 'file' as const, name: 'fake.png', mimeType: 'image/png', size: 21, ...stored },
      }
      await db.insert(blocks).values(block)
      await db.update(boardMembers).set({ role: 'viewer' }).where(eq(boardMembers.boardId, board.id))
      expect((await upload()).status).toBe(403)
      expect((await read()).status).toBe(415)
      params.delete('preview')
      const download = await handleFile(request('/api/files?' + params))
      const response = await handleFile(request(download.headers.get('location')!))
      expect(response.headers.get('Content-Disposition')).toMatch(/^attachment/)
      expect(await response.text()).toBe('<html>original</html>')
      await db.delete(boardMembers).where(eq(boardMembers.boardId, board.id))
      expect((await read()).status).toBe(403)
    } finally {
      await db.delete(boards).where(eq(boards.id, board.id))
    }
  } finally {
    await db.delete(users).where(eq(users.id, id))
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})
