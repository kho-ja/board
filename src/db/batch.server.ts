import { db } from './client'
import type { Mutation } from './batch'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export function applyBatch<I, U, Row>(
  boardId: string,
  mutations: Mutation<I, U>[],
  insert: (boardId: string, row: I, tx: Tx) => Promise<Row[]>,
  update: (boardId: string, id: string, patch: U, tx: Tx) => Promise<Row[]>,
  remove: (boardId: string, id: string, tx: Tx) => Promise<Row[]>,
) {
  return db.transaction(async tx => {
    const rows: Row[] = []
    for (const mutation of mutations) {
      if (mutation.op === 'delete') {
        await remove(boardId, mutation.id, tx)
        continue
      }
      const [row] = mutation.op === 'insert'
        ? await insert(boardId, mutation.row, tx)
        : await update(boardId, mutation.id, mutation.changes, tx)
      if (!row) throw new Error('Board update failed. Reload the board and retry.')
      rows.push(row)
    }
    return rows
  })
}
