import { expect, it } from 'vitest'
import { createAiServerTools } from './tools.server'

it('exposes only approval-free reads to board viewers', () => {
  const tools = createAiServerTools('viewer-board', { canEdit: false })
  expect(tools.map(t => t.name).sort()).toEqual([
    'board_context', 'board_query_blocks', 'board_summary', 'board_traverse_graph',
  ])
  expect(tools.every(t => !t.needsApproval)).toBe(true)
})

it('rejects oversized UTF-8 files before writing', async () => {
  const tool = createAiServerTools('no-write').find(t => t.name === 'board_create_files')
  const result = await tool?.execute?.({
    files: [{ name: 'large.txt', mimeType: 'text/plain', content: '界'.repeat(90000) }],
  })
  expect(result.results[0]).toMatchObject({ ok: false, error: 'Inline file exceeds 256 KiB.' })
})
