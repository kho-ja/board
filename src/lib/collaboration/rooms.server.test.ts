import { expect, it, vi } from 'vitest'
import { changed, disconnect, join, updatePresence } from './rooms.server'
import { presence, type Notice } from './protocol'

function connect(board: string, userId: string, editor = true) {
  const messages: Notice[] = []
  const leave = join(board, userId, {
    userId, session: userId, role: editor ? 'editor' : 'viewer', send: event => messages.push(event), close: () => leave(),
  })
  const first = messages.shift()
  if (first?.kind !== 'ready') throw new Error('Expected handshake')
  return { ...first, messages, leave }
}

it('isolates rooms and removes active presence on revocation', () => {
  const a = connect('one', 'a')
  const b = connect('one', 'b', false)
  const c = connect('two', 'c')
  try {
    expect(b.peers).toHaveLength(1)
    const data = { cursor: { x: 11, y: 2 }, moving: [{ id: 'x', x: 1, y: 3 }], selected: ['x'] }
    expect(updatePresence('two', b.token, 'b', data)).toBe(false)
    expect(updatePresence('one', b.token, 'a', data)).toBe(false)
    expect(updatePresence('one', b.token, 'b', data)).toBe(true)
    expect(a.messages.at(-1)).toMatchObject({ kind: 'peer', peer: { name: 'b', moving: [], cursor: data.cursor } })
    changed('one', 'placements', 'source')
    expect(b.messages.at(-1)).toEqual({ kind: 'changed', table: 'placements', source: 'source' })
    disconnect('one', 'b')
    expect(a.messages.at(-1)?.kind).toBe('left')
    expect(updatePresence('one', b.token, 'b', data)).toBe(false)
    expect(c.messages).toHaveLength(0)
  } finally {
    a.leave()
    b.leave()
    c.leave()
  }
})

it('bounds presence and drops stale drag positions when the gesture ends', () => {
  vi.useFakeTimers()
  const a = connect('drag', 'a')
  const b = connect('drag', 'b')
  try {
    const data = { cursor: null, selected: [], moving: [{ id: 'x', x: 12, y: 8 }] }
    expect(presence.safeParse({ ...data, selected: Array(21).fill('x') }).success).toBe(false)
    updatePresence('drag', a.token, 'a', data)
    expect(b.messages.at(-1)).toMatchObject({ peer: { moving: data.moving } })
    vi.advanceTimersByTime(100)
    updatePresence('drag', a.token, 'a', { ...data, moving: [] })
    expect(b.messages.at(-1)).toMatchObject({ peer: { moving: [] } })
  } finally {
    a.leave()
    b.leave()
    vi.useRealTimers()
  }
})
