import { expect, it, vi } from 'vitest'
import { inArray } from 'drizzle-orm'
import { db } from '#/db/client'
import { boards } from '#/db/schema'
import * as queries from '#/db/queries.server'
import { createAiServerTools } from './tools.server'

// Run with BOARD_DB_TEST=1 against a migrated development database.
it.runIf(process.env.BOARD_DB_TEST === '1')('isolates reads and rolls back failed board operations', async () => {
  const id = crypto.randomUUID()
  const other = crypto.randomUUID()
  await db.insert(boards).values([id, other].map(id => ({ id, name: 'Temporary Ask test' })))
  try {
    const tools = createAiServerTools(id)
    const call = (name: string, args: unknown) => {
      const tool = tools.find(t => t.name === name)
      if (!tool?.execute) throw new Error('Missing tool ' + name)
      return tool.execute(args)
    }
    await queries.insertBlock(other, {
      id: crypto.randomUUID(), kind: 'text', data: { kind: 'text', markdown: 'Private' },
    })
    await expect(call('board_create_blocks', { blocks: [
      { title: 'First' }, { title: 'Bad', typeName: 'Missing' },
    ] })).rejects.toThrow('No changes saved')
    const diagram = { nodes: [{ label: 'Feature' }, { label: 'API' }], edges: [{ from: 0, to: 1 }] }
    const failure = vi.spyOn(queries, 'insertLink').mockRejectedValueOnce(new Error('Link failure'))
    try {
      await expect(call('board_make_diagram', diagram)).rejects.toThrow('Link failure')
    } finally {
      failure.mockRestore()
    }
    expect((await call('board_summary', {})).counts).toEqual({ blocks: 0, placed: 0, connections: 0 })
    const result = await call('board_make_diagram', diagram)
    const first = result.results[0].id
    await expect(call('board_edit_blocks', { edits: [
      { id: first, markdown: 'Changed' }, { id: 'missing', markdown: 'Invalid' },
    ] })).rejects.toThrow('No changes saved')
    const hits = await call('board_query_blocks', { textSearch: 'Feature' })
    expect(hits.blocks[0].id).toBe(first)
    expect((await call('board_query_blocks', {})).total).toBe(2)
    const graph = await call('board_traverse_graph', { blockIds: [first], direction: 'outgoing' })
    expect(graph.blocks[1].title).toBe('API')
  } finally {
    await db.delete(boards).where(inArray(boards.id, [id, other]))
  }
})
