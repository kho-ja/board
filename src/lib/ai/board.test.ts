import { queryBlocks, summarizeBoard, traverseGraph } from './board-query'
import { blockQuerySchema, traversalSchema } from './tools'
import type { AiBoardInput } from './board'

import { describe, expect, it } from 'vitest'

import type { BlockData, FieldValue } from '#/types'

import {
  TEXT_BODY_CHARS,
  blockBodyFromData,
  blockTitleFromData,
  objectFieldsFromData,
  serializeBoardForAi,
  typeByName,
} from './board'
import type { AiBlockInput } from './board'

const textBlock = (id: string, markdown: string): AiBlockInput => ({
  id,
  kind: 'text',
  data: { kind: 'text', markdown } as BlockData,
})

const groupBlock = (id: string, name: string): AiBlockInput => ({
  id,
  kind: 'file-group',
  data: { kind: 'file-group', name } as BlockData,
})

const fileBlock = (id: string, name: string): AiBlockInput => ({
  id,
  kind: 'file',
  data: { kind: 'file', name, size: 0, mimeType: 'text/plain' } as BlockData,
})

const objectBlock = (
  id: string,
  schemaId: string,
  values: Record<string, FieldValue>,
): AiBlockInput => ({
  id,
  kind: 'note',
  data: {
    kind: 'note',
    schemaId,
    values,
    title: '',
    body: '',
  } as BlockData,
})

const objectType = (id: string, name: string) => ({
  id,
  name,
  fields: [
    { id: 'f-assignee', name: 'Assignee', fieldType: 'text' as const },
    { id: 'f-priority', name: 'Priority', fieldType: 'number' as const },
  ],
})

describe('blockTitleFromData', () => {
  it('uses the first meaningful line of a text block', () => {
    expect(blockTitleFromData('text', textBlock('a', 'Queue\n\nnotes').data, [])).toBe(
      'Queue',
    )
  })

  it('falls back to "Untitled" for blank text', () => {
    expect(blockTitleFromData('text', textBlock('a', '  \n\n').data, [])).toBe(
      'Untitled',
    )
  })

  it('uses the group name', () => {
    expect(
      blockTitleFromData('file-group', groupBlock('g', 'Archive').data, []),
    ).toBe('Archive')
  })

  it('uses the file name', () => {
    expect(blockTitleFromData('file', fileBlock('f', 'report.pdf').data, [])).toBe(
      'report.pdf',
    )
  })

  it('prefers the first non-empty value for a typed object', () => {
    const data = objectBlock('o', 'task', { Assignee: null, Priority: 3 }).data
    expect(blockTitleFromData('note', data, [objectType('task', 'Task')])).toBe(
      'Task: 3',
    )
  })

  it('falls back to the type name when all values are empty', () => {
    const data = objectBlock('o', 'task', { Assignee: '', Priority: null }).data
    expect(blockTitleFromData('note', data, [objectType('task', 'Task')])).toBe(
      'Task',
    )
  })
})

describe('blockBodyFromData', () => {
  it('returns the markdown for text blocks', () => {
    expect(blockBodyFromData(textBlock('a', 'body').data)).toBe('body')
  })

  it('returns nothing for non-text blocks', () => {
    expect(blockBodyFromData(groupBlock('g', 'x').data)).toBe('')
  })

  it('returns inline file content for AI-authored files', () => {
    const file = fileBlock('f', 'notes.md')
    file.data = {
      kind: 'file',
      name: 'notes.md',
      size: 7,
      mimeType: 'text/markdown',
      content: '# hello',
    }
    expect(blockBodyFromData(file.data)).toBe('# hello')
  })

  it('truncates very long bodies', () => {
    const long = 'x'.repeat(TEXT_BODY_CHARS + 500)
    const body = blockBodyFromData(textBlock('a', long).data)
    expect(body.length).toBe(TEXT_BODY_CHARS)
  })
})

describe('objectFieldsFromData', () => {
  it('pulls values out of a typed object block', () => {
    const data = objectBlock('o', 'task', { Assignee: 'pm', Priority: 1 }).data
    expect(objectFieldsFromData(data)).toEqual({ Assignee: 'pm', Priority: 1 })
  })

  it('returns an empty map for text/file blocks', () => {
    expect(objectFieldsFromData(textBlock('a', 'x').data)).toEqual({})
  })
})

describe('typeByName', () => {
  it('matches case-insensitively', () => {
    const types = [objectType('task', 'Task')]
    expect(typeByName(types, 'task')?.id).toBe('task')
    expect(typeByName(types, '  TASK ')?.id).toBe('task')
  })

  it('returns undefined when missing', () => {
    expect(typeByName([], 'nope')).toBeUndefined()
  })
})

describe('serializeBoardForAi', () => {
  const base = {
    blocks: [
      textBlock('t1', '# Homepage'),
      groupBlock('g1', 'Docs'),
      objectBlock('o1', 'task', { Assignee: 'pm', Priority: 2 }),
      textBlock('t2', '# Unplaced note'),
    ],
    placements: [
      { blockId: 't1', positionX: 0, positionY: 0 },
      { blockId: 'g1', positionX: 40, positionY: 40 },
    ],
    links: [
      { id: 'l1', blockAId: 't1', blockBId: 'g1', type: 'part-of' as const },
      { id: 'l2', blockAId: 'o1', blockBId: 'g1', type: null, label: '' },
    ],
    memberships: [{ id: 'm1', groupId: 'g1', memberId: 't1' }],
    types: [objectType('task', 'Task')],
  }

  it('flags placed, grouped and group blocks', () => {
    const snapshot = serializeBoardForAi(base)
    const byId = new Map(snapshot.blocks.map((b) => [b.id, b]))
    expect(byId.get('t1')?.flags).toEqual(['placed', 'in-group'])
    expect(byId.get('g1')?.flags).toEqual(['placed', 'group'])
    expect(byId.get('t2')?.flags).toEqual([])
  })

  it('carries titles, bodies and object fields', () => {
    const snapshot = serializeBoardForAi(base)
    const byId = new Map(snapshot.blocks.map((b) => [b.id, b]))
    expect(byId.get('t1')?.title).toBe('# Homepage')
    expect(byId.get('t1')?.body).toBe('# Homepage')
    expect(byId.get('o1')?.title).toBe('Task: pm')
    expect(byId.get('o1')?.fields).toEqual({ Assignee: 'pm', Priority: 2 })
  })

  it('projects types with a stable field shape', () => {
    const snapshot = serializeBoardForAi(base)
    expect(snapshot.types).toEqual([
      { id: 'task', name: 'Task', fields: [{ name: 'Assignee', fieldType: 'text' }, { name: 'Priority', fieldType: 'number' }] },
    ])
  })

  it('normalizes connection metadata', () => {
    const snapshot = serializeBoardForAi(base)
    expect(snapshot.connections).toEqual([
      { id: 'l1', from: 't1', to: 'g1', type: 'part-of', label: null },
      { id: 'l2', from: 'o1', to: 'g1', type: 'related-to', label: null },
    ])
  })

  it('carries memberships through', () => {
    const snapshot = serializeBoardForAi(base)
    expect(snapshot.memberships).toEqual([{ groupId: 'g1', memberId: 't1' }])
  })

  it('produces JSON-safe plain data', () => {
    const snapshot = serializeBoardForAi(base)
    expect(() => JSON.stringify(snapshot)).not.toThrow()
  })

  it('resolves custom object field IDs to human-readable field names', () => {
    const snapshot = serializeBoardForAi({
      blocks: [
        objectBlock('o1', 'task', {
          'f-assignee': 'Ada',
          'f-priority': 1,
        }),
      ],
      placements: [],
      links: [],
      memberships: [],
      types: [objectType('task', 'Task')],
    })
    expect(snapshot.blocks[0]?.fields).toEqual({
      Assignee: 'Ada',
      Priority: 1,
    })
  })

  it('preserves orphaned custom object field keys when removed from schema or schema is missing', () => {
    const snapshot = serializeBoardForAi({
      blocks: [
        objectBlock('o1', 'task', {
          'f-assignee': 'Ada',
          'f-removed-uuid': 'Legacy note',
        }),
        objectBlock('o2', 'deleted-schema', {
          'f-orphan-only': 'Kept verbatim',
        }),
      ],
      placements: [],
      links: [],
      memberships: [],
      types: [objectType('task', 'Task')],
    })
    const byId = new Map(snapshot.blocks.map((b) => [b.id, b]))
    expect(byId.get('o1')?.fields).toEqual({
      Assignee: 'Ada',
      'f-removed-uuid': 'Legacy note',
    })
    expect(byId.get('o2')?.fields).toEqual({
      'f-orphan-only': 'Kept verbatim',
    })
  })
})

describe('targeted board reads', () => {
  const board: AiBoardInput = {
    types: [objectType('task', 'Task')],
    blocks: [
      objectBlock('a', 'task', { 'f-priority': 3, 'f-assignee': 'Alice' }),
      objectBlock('b', 'task', { 'f-priority': 0 }),
      textBlock('c', 'Release\n' + 'x'.repeat(9000) + 'needle'),
      groupBlock('g', 'Projects'),
      fileBlock('f', 'a'.repeat(165) + 'budget.csv'),
    ],
    placements: [{ blockId: 'a' }],
    memberships: [{ memberId: 'f', groupId: 'g' }],
    links: [
      { id: 'ab', blockAId: 'a', blockBId: 'b', type: 'depends-on' },
      { id: 'bc', blockAId: 'b', blockBId: 'c', type: 'part-of' },
      { id: 'ca', blockAId: 'c', blockBId: 'a', type: 'depends-on' },
      { id: 'ga', blockAId: 'g', blockBId: 'a', type: 'related-to' },
    ],
  }

  it('lists schemas and group sizes without note bodies', () => {
    const summary = summarizeBoard(board)
    expect(summary.counts).toEqual({ blocks: 5, placed: 1, connections: 4 })
    expect(summary.groups[0]).toMatchObject({ id: 'g', members: 1 })
    expect(summary.types[0].fields[1].name).toBe('Priority')
    expect(JSON.stringify(summary)).not.toContain('Release')
  })

  it('combines named fields with placement and type', () => {
    const result = queryBlocks(board, {
      typeName: 'task', placed: true,
      fieldFilters: [
        { field: 'Assignee', op: 'contains', value: 'LIC' },
        { field: 'Priority', op: 'gt', value: 2 },
        { field: 'Priority', op: 'lt', value: 4 },
      ],
    })
    expect(result.blocks.map(b => b.id)).toEqual(['a'])
    expect(result.blocks[0]).not.toHaveProperty('body')
    expect(queryBlocks(board, { placed: false, fieldFilters: [
      { field: 'Priority', op: 'eq', value: 0 },
      { field: 'Assignee', op: 'isEmpty' },
    ] }).blocks.map(b => b.id)).toEqual(['b'])
  })

  it('searches full file names within a group while keeping returned titles short', () => {
    const hits = queryBlocks(board, { inGroupId: 'g', textSearch: 'BUDGET' })
    expect(hits.blocks.map(b => b.id)).toEqual(['f'])
    expect(hits.blocks[0].title).toHaveLength(160)
    expect(queryBlocks(board, { inGroupId: 'g' }).total).toBe(1)
  })

  it('searches beyond the returned excerpt and reports partial pages', () => {
    expect(queryBlocks(board, { limit: 1 })).toMatchObject({ total: 5, truncated: true })
    const hit = queryBlocks(board, { kind: 'text', textSearch: 'NEEDLE', includeBody: true })
    expect(hit.blocks[0].body).toHaveLength(TEXT_BODY_CHARS)
    expect(blockQuerySchema.safeParse({ limit: 101 }).success).toBe(false)
    expect(traversalSchema.safeParse({ blockIds: ['a'], maxDepth: 7 }).success).toBe(false)
  })

  it('follows direction, symmetric links and type restrictions without revisiting cycles', () => {
    const out = traverseGraph(board, { blockIds: ['a'], direction: 'outgoing', maxDepth: 5 })
    expect(out.blocks.map(b => [b.id, b.depth])).toEqual([['a', 0], ['b', 1], ['g', 1], ['c', 2]])
    const incoming = traverseGraph(board, {
      blockIds: ['a', 'missing'], direction: 'incoming', types: ['depends-on'],
    })
    expect(incoming.unknownIds).toEqual(['missing'])
    expect(incoming.blocks.map(b => b.id)).toEqual(['a', 'c'])
    expect(traverseGraph(board, { blockIds: ['a', 'b'] }).blocks).toHaveLength(4)
  })
})
