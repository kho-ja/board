import type { BoardRole } from '#/lib/boards/roles'
import { z } from 'zod'

export const tables = ['blocks', 'placements', 'memberships', 'links', 'types', 'views'] as const
export type Table = typeof tables[number]
export const presenceLimit = 20
const coordinate = z.number().min(-1e8).max(1e8)
const point = z.object({ x: coordinate, y: coordinate })
export const presence = z.object({
  cursor: point.nullable(),
  selected: z.array(z.string().max(128)).max(presenceLimit),
  moving: z.array(point.extend({ id: z.string().max(128) })).max(presenceLimit),
})
export type Presence = z.infer<typeof presence>
export type Peer = Presence & { id: string; name: string }
export type Notice =
  | { kind: 'ready'; role: BoardRole; token: string; peers: Peer[] }
  | { kind: 'peer'; peer: Peer }
  | { kind: 'denied' }
  | { kind: 'left'; id: string }
  | { kind: 'changed'; table: Table; source?: string }

// Shared by this tab's query collections and its EventSource. Never used for authorization.
export const tabId = typeof window === 'undefined' ? undefined : crypto.randomUUID()
