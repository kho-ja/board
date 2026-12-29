import { and, eq, sql } from 'drizzle-orm'
import { db } from '#/db/client'
import { blocks } from '#/db/schema'
import { requireBoardAccess } from '#/lib/auth/guards.server'
import { boundedBody, maxBytes, previewType, readStoredFile, storeFile, ticket, validTicket } from './storage.server'

export async function handleFile(request: Request) {
  const params = new URL(request.url).searchParams
  const board = params.get('board') ?? ''
  const upload = request.method === 'PUT'
  const access = await requireBoardAccess(board, upload ? 'editor' : 'viewer').catch(() => null)
  if (!access) return new Response(null, { status: 403 })
  const user = access.user.id
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
  })
  const key = params.get('key') ?? ''
  if (!upload && !params.has('sig')) {
    if (!/^[a-f0-9]{64}$/.test(key)) return new Response(null, { status: 400 })
    headers.set('Location', ticket(params, user, 'GET'))
    return new Response(null, { status: 307, headers })
  }
  if (!validTicket(params, user, request.method)) return new Response(null, { status: 403 })
  if (upload) {
    if (Number(request.headers.get('content-length')) > maxBytes) return new Response(null, { status: 413 })
    const bytes = await boundedBody(request)
    if (!bytes) return new Response(null, { status: 413 })
    try {
      return Response.json(await storeFile(board, bytes), { headers })
    } catch (error) {
      return new Response(null, { status: error instanceof RangeError ? 507 : 500 })
    }
  }
  const [row] = await db.select({ id: blocks.id }).from(blocks).where(and(
    eq(blocks.boardId, board), eq(blocks.kind, 'file'),
    sql`${blocks.data}->>'storageKey' = ${key}`,
  )).limit(1)
  const bytes = row && await readStoredFile(board, key)
  if (!bytes) return new Response(null, { status: 404 })
  const type = previewType(bytes)
  const inline = params.has('preview')
  if (inline && type === 'application/octet-stream') return new Response(null, { status: 415 })
  const name = encodeURIComponent(params.get('name') || 'download').replace(/'/g, '%27')
  headers.set('Content-Disposition', inline ? 'inline' : "attachment; filename*=UTF-8''" + name)
  headers.set('Content-Type', inline ? type : 'application/octet-stream')
  headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'self'")
  return new Response(new Uint8Array(bytes), { headers })
}
