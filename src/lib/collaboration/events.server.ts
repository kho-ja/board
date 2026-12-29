import { getCookie } from '@tanstack/react-start/server'
import { and, eq, gt } from 'drizzle-orm'
import { db } from '#/db/client'
import { sessions, boardMembers } from '#/db/schema'
import { requireBoardRead } from '#/lib/auth/guards.server'
import { DEV_SESSION_COOKIE, getSessionCookieName, hashToken } from '#/lib/auth/session.server'
import { canEditBoard } from '#/lib/boards/roles'
import { join, updatePresence } from './rooms.server'
import { presence } from './protocol'

const sessionId = () => hashToken(getCookie(getSessionCookieName()) ?? getCookie(DEV_SESSION_COOKIE) ?? '')

export async function publish(request: Request) {
  const board = new URL(request.url).searchParams.get('board') ?? ''
  const token = request.headers.get('x-presence-token') ?? ''
  const length = Number(request.headers.get('content-length'))
  if (!length || length > 32768) return new Response(null, { status: 413 })
  const parsed = presence.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response(null, { status: 400 })
  const ok = updatePresence(board, token, sessionId(), parsed.data)
  return new Response(null, { status: ok ? 204 : 403 })
}

export async function subscribe(request: Request) {
  const board = new URL(request.url).searchParams.get('board') ?? ''
  const access = await requireBoardRead(board).catch(() => null)
  if (!access) return new Response(null, { status: 403 })
  const { user, membership } = access
  const session = sessionId()
  const encoder = new TextEncoder()
  let stop: () => void = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      stop = () => {
        if (closed) return
        closed = true
        clearInterval(timer)
        request.signal.removeEventListener('abort', stop)
        leave()
        try { controller.close() } catch { /* stream already cancelled */ }
      }
      const write = (text: string) => {
        if (closed) return
        if ((controller.desiredSize ?? 0) <= 0) return stop()
        try { controller.enqueue(encoder.encode(text)) } catch { stop() }
      }
      const leave = join(board, user.name?.trim().slice(0, 40) || 'Member', {
        session, userId: user.id, editor: canEditBoard(membership.role),
        send: event => write('data: ' + JSON.stringify(event) + '\n\n'),
        close: stop,
      })
      const timer = setInterval(async () => {
        try {
          const [row] = await db.select({ role: boardMembers.role }).from(sessions)
            .innerJoin(boardMembers, eq(sessions.userId, boardMembers.userId))
            .where(and(eq(sessions.id, session), gt(sessions.expiresAt, new Date()), eq(boardMembers.boardId, board)))
          if (row?.role !== membership.role) return stop()
          write(': heartbeat\n\n')
        } catch { stop() }
      }, 15000)
      request.signal.addEventListener('abort', stop, { once: true })
      if (request.signal.aborted) stop()
    },
    cancel() { stop() },
  }, { highWaterMark: 64 })
  return new Response(stream, { headers: {
    'Content-Type': 'text/event-stream', 'Cache-Control': 'private, no-store, no-transform',
    'X-Accel-Buffering': 'no',
  } })
}
