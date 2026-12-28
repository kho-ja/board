import type { z } from 'zod'
import type { blockQuerySchema, traversalSchema } from './tools'
import { blockBodyFromData, blockTitleFromData } from './board'
import type { AiBoardInput, AiBlockInput, AiLinkInput } from './board'
import { resolveObjectFields } from '#/lib/board/object-fields'

type Query = z.infer<typeof blockQuerySchema>
type Filter = NonNullable<Query['fieldFilters']>[number]

function matches(actual: unknown, { op, value }: Filter) {
  switch (op) {
    case 'isEmpty': return actual == null || actual === ''
    case 'eq': return value !== undefined && actual === value
    case 'contains': return typeof actual === 'string' && typeof value === 'string'
      && actual.toLowerCase().includes(value.toLowerCase())
    case 'gt': return typeof actual === 'number' && typeof value === 'number' && actual > value
    case 'lt': return typeof actual === 'number' && typeof value === 'number' && actual < value
  }
}

function describeBlock(board: AiBoardInput, block: AiBlockInput) {
  return {
    id: block.id,
    kind: block.kind,
    title: blockTitleFromData(block.kind, block.data, board.types).slice(0, 160),
  }
}

export function summarizeBoard(board: AiBoardInput) {
  const placed = new Set(board.placements.map(p => p.blockId))
  const sizes = new Map<string, number>()
  for (const m of board.memberships) sizes.set(m.groupId, (sizes.get(m.groupId) ?? 0) + 1)
  return {
    counts: {
      blocks: board.blocks.length,
      placed: board.blocks.filter(b => placed.has(b.id)).length,
      connections: board.links.length,
    },
    types: board.types.map(({ id, name, fields }) => ({
      id, name, fields: fields.map(({ name, fieldType }) => ({ name, fieldType })),
    })),
    groups: board.blocks.filter(b => b.kind === 'file-group').map(b => ({
      ...describeBlock(board, b), members: sizes.get(b.id) ?? 0,
    })),
  }
}

export function queryBlocks(board: AiBoardInput, query: Query) {
  const placed = new Set(board.placements.map(p => p.blockId))
  const members = new Set(board.memberships.filter(m => m.groupId === query.inGroupId).map(m => m.memberId))
  const search = query.textSearch?.trim().toLowerCase()
  const blocks = []
  // Cap body-bearing responses at ten excerpts, even for broad searches.
  const limit = Math.min(query.limit ?? 20, query.includeBody ? 10 : 100)
  let total = 0
  for (const block of board.blocks) {
    if (query.blockIds && !query.blockIds.includes(block.id)) continue
    if (query.kind && block.kind !== query.kind) continue
    if (query.placed !== undefined && placed.has(block.id) !== query.placed) continue
    if (query.inGroupId && !members.has(block.id)) continue
    const { schema, fields } = resolveObjectFields(block.data, board.types, block.kind)
    if (query.typeName && schema?.name.toLowerCase() !== query.typeName.trim().toLowerCase()) continue
    if (query.fieldFilters && !query.fieldFilters.every(f =>
      (Object.hasOwn(fields, f.field) || schema?.fields.some(def => def.name === f.field))
      && matches(fields[f.field], f),
    )) continue
    const { data } = block
    const body = 'markdown' in data ? data.markdown : 'content' in data ? data.content : ''
    const info = describeBlock(board, block)
    if (search && ![info.title, body, ...Object.values(fields)].some(v =>
      String(v ?? '').toLowerCase().includes(search))) continue
    total++
    if (blocks.length >= limit) continue
    blocks.push({
      ...info, placed: placed.has(block.id), typeName: schema?.name, fields,
      ...(query.includeBody ? { body: blockBodyFromData(data) } : {}),
    })
  }
  return { blocks, total, truncated: total > blocks.length }
}

export function traverseGraph(board: AiBoardInput, query: z.infer<typeof traversalSchema>) {
  const byId = new Map(board.blocks.map(b => [b.id, b]))
  const adjacent = new Map<string, AiLinkInput[]>()
  const add = (id: string, edge: AiLinkInput) => {
    const list = adjacent.get(id) ?? []
    list.push(edge)
    adjacent.set(id, list)
  }
  for (const edge of board.links) {
    const type = edge.type ?? 'related-to'
    if (query.types && !query.types.includes(type)) continue
    if (!byId.has(edge.blockAId) || !byId.has(edge.blockBId)) continue
    if (type === 'related-to' || query.direction !== 'incoming') add(edge.blockAId, edge)
    if (type === 'related-to' || query.direction !== 'outgoing') add(edge.blockBId, edge)
  }
  const roots = [...new Set(query.blockIds)]
  const depth = new Map(roots.filter(id => byId.has(id)).map(id => [id, 0]))
  const edges = new Map<string, AiLinkInput>()
  let truncated = false
  // Map iteration visits appended nodes in breadth-first order.
  walk: for (const [id, distance] of depth) {
    if (distance >= (query.maxDepth ?? 1)) continue
    for (const edge of adjacent.get(id) ?? []) {
      if (edges.has(edge.id)) continue
      const next = edge.blockAId === id ? edge.blockBId : edge.blockAId
      if (edges.size >= 200 || (!depth.has(next) && depth.size >= 100)) {
        truncated = true
        break walk
      }
      edges.set(edge.id, edge)
      if (!depth.has(next)) depth.set(next, distance + 1)
    }
  }
  return {
    blocks: Array.from(depth, ([id, depth]) => ({ ...describeBlock(board, byId.get(id)!), depth })),
    connections: Array.from(edges.values(), e => ({
      id: e.id, from: e.blockAId, to: e.blockBId, type: e.type ?? 'related-to', label: e.label,
    })),
    unknownIds: roots.filter(id => !byId.has(id)),
    truncated,
  }
}
