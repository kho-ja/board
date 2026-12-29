import { canEditBoard, type BoardRole } from '#/lib/boards/roles'
import type { Notice, Peer, Presence, Table } from './protocol'

interface Connection {
  userId: string
  session: string
  role: BoardRole
  send: (event: Notice) => void
  close: () => void
}
type Member = Connection & { peer: Peer; lastUpdate: number }
const rooms = new Map<string, Map<string, Member>>()

export function join(board: string, name: string, connection: Connection) {
  const room = rooms.get(board) ?? new Map<string, Member>()
  rooms.set(board, room)
  const token = crypto.randomUUID()
  const peer: Peer = { id: crypto.randomUUID(), name, cursor: null, selected: [], moving: [] }
  const peers = Array.from(room.values(), m => m.peer)
  room.set(token, { ...connection, peer, lastUpdate: 0 })
  connection.send({ kind: 'ready', role: connection.role, token, peers })
  for (const m of room.values()) if (m.peer !== peer) m.send({ kind: 'peer', peer })
  return () => {
    if (!room.delete(token)) return
    if (!room.size) rooms.delete(board)
    for (const m of room.values()) m.send({ kind: 'left', id: peer.id })
  }
}

export function updatePresence(board: string, token: string, session: string, data: Presence) {
  const room = rooms.get(board)
  const member = room?.get(token)
  if (!room || !member || member.session !== session) return false
  const now = Date.now()
  if (now - member.lastUpdate < 40) return true
  member.lastUpdate = now
  member.peer = { ...member.peer, cursor: data.cursor, selected: data.selected, moving: canEditBoard(member.role) ? data.moving : [] }
  for (const m of room.values()) if (m !== member) m.send({ kind: 'peer', peer: member.peer })
  return true
}

// A membership change during the asynchronous access check must invalidate that check.
let accessRevision = 0
export const revision = () => accessRevision

export function disconnect(board: string, userId?: string) {
  accessRevision++
  rooms.get(board)?.forEach(m => {
    if (!userId || m.userId === userId) m.close()
  })
}

export function changed(board: string, table: Table, source?: string) {
  rooms.get(board)?.forEach(m => m.send({ kind: 'changed', table, source }))
}
