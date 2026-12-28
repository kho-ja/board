import { inArray, eq } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { db } from '#/db/client'
import { boards, boardMembers, users } from '#/db/schema'
import { changeBoardMember, createBoard } from './queries.server'

it.runIf(process.env.BOARD_DB_TEST === '1')('serializes competing owner changes and prevents sharing away the last owner', async () => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  await db.insert(users).values(ids.map(id => ({ id, email: id + '@example.invalid', passwordHash: 'test' })))
  try {
    const board = await createBoard(ids[0], 'Owner concurrency test')
    try {
      await expect(changeBoardMember(board.id, ids[0], ids[0], { action: 'share', role: 'viewer' }))
        .rejects.toThrow('at least one owner')
      await changeBoardMember(board.id, ids[0], ids[1], { action: 'share', role: 'editor' })
      await expect(changeBoardMember(board.id, ids[1], ids[1], { action: 'setRole', role: 'owner' }))
        .rejects.toThrow('permission')
      await changeBoardMember(board.id, ids[0], ids[1], { action: 'setRole', role: 'owner' })
      const outcomes = await Promise.allSettled([
        changeBoardMember(board.id, ids[0], ids[0], { action: 'remove' }),
        changeBoardMember(board.id, ids[1], ids[1], { action: 'setRole', role: 'viewer' }),
      ])
      expect(outcomes.filter(r => r.status === 'fulfilled')).toHaveLength(1)
      const members = await db.select().from(boardMembers).where(eq(boardMembers.boardId, board.id))
      expect(members.filter(m => m.role === 'owner')).toHaveLength(1)
    } finally {
      await db.delete(boards).where(eq(boards.id, board.id))
    }
  } finally {
    await db.delete(users).where(inArray(users.id, ids))
  }
})
