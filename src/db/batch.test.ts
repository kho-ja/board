import { expect, it } from 'vitest'
import { inArray } from 'drizzle-orm'
import { BlockBatch, PlacementBatch } from './batch'
import { applyBatch } from './batch.server'
import { db } from './client'
import { boards } from './schema'
import {
  insertBlock, insertPlacement, listPlacements, updatePlacement, deletePlacement,
} from './queries.server'

it('validates all changes before dispatch and rejects immutable keys', () => {
  const boardId = 'b'
  const patch = (changes: unknown) => PlacementBatch.safeParse({
    boardId, mutations: [{ op: 'update', id: 'a', changes }],
  }).success
  expect(PlacementBatch.safeParse({ boardId, mutations: [{
    op: 'insert', row: { blockId: '', positionX: 0, positionY: 0 },
  }] }).success).toBe(false)
  expect(BlockBatch.safeParse({ boardId, mutations: [{
    op: 'insert', row: { id: '', kind: 'text', data: { kind: 'text', markdown: 'x' } },
  }] }).success).toBe(false)
  expect(patch({ positionX: 0 })).toBe(true)
  expect(patch({ positionX: 'bad' })).toBe(false)
  expect(patch({ positionY: Infinity })).toBe(false)
  expect(patch({})).toBe(false)
  expect(patch({ positionX: 1, boardId: 'other' })).toBe(false)
  expect(BlockBatch.safeParse({ boardId, mutations: [{
    op: 'insert', row: { id: 'a', kind: 'file', data: { kind: 'text', markdown: 'x' } },
  }] }).success).toBe(false)
})

it.runIf(process.env.BOARD_DB_TEST === '1')('rolls back a batch containing another board’s placement', async () => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  await db.insert(boards).values(ids.map(id => ({ id, name: 'Temporary placement batch test' })))
  try {
    for (const id of ids) {
      await insertBlock(id, { id, kind: 'text', data: { kind: 'text', markdown: 'test' } })
      await insertPlacement(id, { blockId: id, positionX: 0, positionY: 0 })
    }
    const mutations = ids.map(id => ({ op: 'update' as const, id, changes: { positionX: 55 } }))
    await expect(applyBatch(ids[0], mutations, insertPlacement, updatePlacement, deletePlacement))
      .rejects.toThrow('Board update failed')
    for (const id of ids) expect((await listPlacements(id))[0].positionX).toBe(0)
    const saved = await applyBatch(ids[0], mutations.slice(0, 1), insertPlacement, updatePlacement, deletePlacement)
    expect(saved[0].positionX).toBe(55)
  } finally {
    await db.delete(boards).where(inArray(boards.id, ids))
  }
})
