import type { Table } from '#/lib/collaboration/protocol'
import type { QueryCollectionUtils } from '@tanstack/query-db-collection'
import type { Mutation } from '#/db/batch'

// Remote snapshots must land after any responses still writing to this collection.
const pendingWrites = new Map<string, Promise<unknown>>()
export async function waitForWrites(board: string, table: Table) {
  const key = table + ':' + board
  while (pendingWrites.has(key)) await pendingWrites.get(key)
}

export type Writes<Row extends object> = Pick<QueryCollectionUtils<Row, string>, 'writeBatch' | 'writeDelete' | 'writeUpsert'>

// A drag or import can invoke collection.update/insert once per row in one turn.
// Share the request and persistence promise, preserving order across turns.
export function batchHandlers<Row extends object>(
  board: string,
  table: Table,
  send: (mutations: Mutation<Row, Partial<Row>>[]) => Promise<Row[]>,
  getKey: (row: Row) => string,
  getUtils: () => Writes<Row>,
) {
  let pending: Mutation<Row, Partial<Row>>[] = []
  let scheduled: Promise<{ refetch: false }> | undefined
  let tail = Promise.resolve()

  const write = (utils: Writes<Row>, changes: Mutation<Row, Partial<Row>>[]): Promise<{ refetch: false }> => {
    pending.push(...changes)
    scheduled ??= Promise.resolve().then(() => {
      const mutations = pending
      pending = []
      scheduled = undefined
      const commit = tail.then(async () => {
        const rows = await send(mutations)
        const inserted = new Set<string>()
        const final = new Map<string, Row | null>()
        let index = 0
        for (const mutation of mutations) {
          if (mutation.op === 'delete') {
            // An insert undone in this turn never entered the synced store.
            if (inserted.delete(mutation.id)) final.delete(mutation.id)
            else final.set(mutation.id, null)
          } else {
            const row = rows[index++]
            const key = getKey(row)
            if (mutation.op === 'insert' && !final.has(key)) inserted.add(key)
            final.set(key, row)
          }
        }
        utils.writeBatch(() => {
          for (const [key, row] of final) {
            if (row) utils.writeUpsert(row)
            else utils.writeDelete(key)
          }
        })
      })
      tail = commit.catch(() => {})
      return commit.then(() => ({ refetch: false as const }))
    })
    const key = table + ':' + board
    const settled = scheduled.catch(() => {})
    pendingWrites.set(key, settled)
    void settled.then(() => {
      if (pendingWrites.get(key) === settled) pendingWrites.delete(key)
    })
    return scheduled
  }

  type Params = {
    transaction: {
      mutations: readonly { modified: Row; changes: Partial<Row>; key: unknown }[]
    }
  }

  return {
    onInsert: ({ transaction }: Params) => write(getUtils(), transaction.mutations.map(m => ({
      op: 'insert', row: m.modified,
    }))),
    onUpdate: ({ transaction }: Params) => write(getUtils(), transaction.mutations.map(m => ({
      op: 'update', id: getKey(m.modified), changes: m.changes,
    }))),
    onDelete: ({ transaction }: Params) => write(getUtils(), transaction.mutations.map(m => ({
      op: 'delete', id: String(m.key),
    }))),
  }
}
