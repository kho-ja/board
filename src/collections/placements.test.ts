import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { createPlacementsCollection } from './placements'
import { PlacementBatch } from '#/db/batch'
import { listPlacementsFn, mutatePlacementsFn } from '#/db/queries.functions'

vi.mock('#/db/queries.functions', () => ({
  listPlacementsFn: vi.fn(),
  mutatePlacementsFn: vi.fn(),
}))

it('persists ten separate drag updates in one request without a second list fetch', async () => {
  const client = new QueryClient()
  const rows = Array.from({ length: 10 }, (_, i) => ({
    boardId: 'test', blockId: String(i), positionX: i, positionY: 0,
  }))
  vi.mocked(listPlacementsFn).mockResolvedValue(rows)
  vi.mocked(mutatePlacementsFn).mockImplementation(async ({ data }) => {
    const { mutations } = PlacementBatch.parse(data)
    return mutations.flatMap(m => m.op === 'update'
      ? [{ ...rows[Number(m.id)], ...m.changes, positionY: 42 }]
      : [])
  })
  const collection = createPlacementsCollection(client, 'test')
  try {
    await collection.preload()
    const moves = rows.map(row => collection.update(row.blockId, draft => {
      draft.positionX += 100
    }))
    await Promise.all(moves.map(t => t.isPersisted.promise))
    expect(mutatePlacementsFn).toHaveBeenCalledTimes(1)
    expect(collection.get('3')).toMatchObject({ positionX: 103, positionY: 42 })
    await collection.delete(rows.map(row => row.blockId)).isPersisted.promise
    expect(collection.size).toBe(0)
    expect(mutatePlacementsFn).toHaveBeenCalledTimes(2)
    expect(listPlacementsFn).toHaveBeenCalledTimes(1)
  } finally {
    await collection.cleanup()
    client.clear()
  }
})

it('applies the final state for fast edits, then recovers after a rejected write', async () => {
  const client = new QueryClient()
  const row = { boardId: 'fast', blockId: 'a', positionX: 1, positionY: 0 }
  vi.mocked(listPlacementsFn).mockResolvedValue([])
  const save = vi.mocked(mutatePlacementsFn).mockReset()
  save.mockResolvedValueOnce([row])
  const collection = createPlacementsCollection(client, 'fast')
  try {
    await collection.preload()
    const insert = collection.insert(row)
    const undo = collection.delete('a')
    await Promise.all([insert.isPersisted.promise, undo.isPersisted.promise])
    expect(collection.size).toBe(0)
    expect(save).toHaveBeenCalledTimes(1)
    save.mockResolvedValueOnce([row])
    await collection.insert(row).isPersisted.promise
    save.mockRejectedValueOnce(new Error('Write rejected'))
    const failed = collection.update('a', draft => { draft.positionX = 5 })
    await expect(failed.isPersisted.promise).rejects.toThrow('Write rejected')
    expect(collection.get('a')?.positionX).toBe(1)
    save.mockResolvedValueOnce([{ ...row, positionX: 8 }, { ...row, positionX: 12 }])
    const first = collection.update('a', draft => { draft.positionX = 8 })
    const last = collection.update('a', draft => { draft.positionX = 12 })
    await Promise.all([first.isPersisted.promise, last.isPersisted.promise])
    expect(collection.get('a')?.positionX).toBe(12)
    expect(save).toHaveBeenCalledTimes(4)
  } finally {
    await collection.cleanup()
    client.clear()
  }
})
