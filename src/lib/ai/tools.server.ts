import { changed } from '#/lib/collaboration/rooms.server'
import type { Table } from '#/lib/collaboration/protocol'
import { db } from '#/db/client'
import { queryBlocks, summarizeBoard, traverseGraph } from './board-query'
import type { AnyServerTool } from '@tanstack/ai'

import { connectionExists } from '#/lib/board/connections'
import type {
  BlockData,
  ConnectionType,
  FieldValue,
  FileBlockData,
  FileGroupBlockData,
  TextBlockData,
} from '#/types'

import {
  insertBlock,
  insertLink,
  insertPlacement,
  listBlocks,
  listBlockDirectory,
  listLinks,
  listMemberships,
  listPlacements,
  listTypes,
  updateBlock,
  upsertPlacement,
} from '#/db/queries.server'

import {
  serializeBoardForAi,
  type AiBoardInput,
} from './board'

import { layoutDiagram } from './diagram'

import {
  boardConnectBlocksDef,
  boardCreateBlocksDef,
  boardContextDef,
  boardSummaryDef,
  boardQueryDef,
  boardTraverseDef,
  boardCreateFilesDef,
  boardEditBlocksDef,
  boardMakeDiagramDef,
} from './tools'

/**
 * M15 — server-only tool handlers for the board chat. This module lives out of
 * the client graph (AskPanel never imports it): it reads and mutates Postgres
 * through the AI tools connected to their definitions in ./tools.
 *
 * The tools are built per request, bound to one board. That binding is the
 * only thing that decides which rows the assistant can touch, and it is set
 * from the board the request was authorised for — never from the request body
 * alone.
 */

// Throw inside the transaction to roll back earlier writes in the same request.
function assertBatchSucceeded(results: readonly { ok: boolean; error?: string }[]) {
  const failure = results.find(result => !result.ok)
  if (failure) throw new Error((failure.error ?? 'Batch failed.') + ' No changes saved.')
}

export interface AiServerToolsOptions {
  /** Viewers get only read tools. */
  canEdit?: boolean
}

export function createAiServerTools(
  boardId: string,
  options: AiServerToolsOptions = {},
) {
  const canEdit = options.canEdit ?? true
  const notifyCommit = (...tables: Table[]) => <T>(result: T) => {
    for (const table of tables) changed(boardId, table)
    return result
  }

  const readBoard = async (mode: 'summary' | 'query' | 'graph' | 'full'): Promise<AiBoardInput> => {
    const [blocks, placements, links, memberships, types] = await Promise.all([
      mode === 'summary' ? listBlockDirectory(boardId) : listBlocks(boardId),
      mode === 'graph' ? [] : listPlacements(boardId),
      mode === 'query' ? [] : listLinks(boardId),
      mode === 'graph' ? [] : listMemberships(boardId),
      listTypes(boardId),
    ])

    return { blocks, placements, links, memberships, types }
  }

  const boardContext = boardContextDef.server(async () => serializeBoardForAi(await readBoard('full')))
  const summary = boardSummaryDef.server(async () => summarizeBoard(await readBoard('summary')))
  const query = boardQueryDef.server(async input => queryBlocks(await readBoard('query'), input))
  const traverse = boardTraverseDef.server(async input => traverseGraph(await readBoard('graph'), input))

  /**
   * Create new blocks on the board (unplaced assets — the users places them, or
   * the assistant connects them afterwards). Mutates the database, so it is
   * gated behind a user approval.
   */
  const boardCreateBlocks = boardCreateBlocksDef.server(
    async ({ blocks: requested }) => db.transaction(async tx => {
      const types = await listTypes(boardId, tx)

      const results: Array<{
        ok: boolean
        id?: string
        kind?: string
        title: string
        error?: string
      }> = []

      for (const req of requested) {
        let kind: string
        let data: BlockData

        if (req.typeName) {
          const typeName = req.typeName
          const typeDef = types.find(
            (t) => t.name.toLowerCase() === typeName.trim().toLowerCase(),
          )
          if (!typeDef) {
            results.push({
              ok: false,
              title: req.title,
              error:
                `Unknown custom type "${typeName}". ` +
                (types.length
                  ? `Available types: ${types.map((t) => t.name).join(', ')}.`
                  : 'There are no custom types on this board yet.'),
            })
            continue
          }
          const values: Record<string, FieldValue> = {}
          for (const field of typeDef.fields) {
            const value = req.values?.[field.name]
            if (value !== undefined && value !== null) values[field.id] = value
          }
          kind = typeDef.id
          data = { kind: typeDef.id, schemaId: typeDef.id, values }
        } else if (req.kind === 'file-group') {
          kind = 'file-group'
          data = { kind: 'file-group', name: req.title, currentView: 'card' }
        } else {
          kind = 'text'
          data = { kind: 'text', markdown: req.title }
        }

        const inserted = await insertBlock(boardId, {
          id: crypto.randomUUID(),
          kind,
          data,
        }, tx)
        const row = inserted[0]
        if (!row) {
          results.push({ ok: false, title: req.title, error: 'Insert failed' })
          continue
        }
        results.push({ ok: true, id: row.id, kind, title: req.title })
      }

      assertBatchSucceeded(results)
      return { results }
    }).then(notifyCommit('blocks', 'placements')),
  )

  /**
   * Create a typed connection between two existing blocks. Mutates the
   * database, so it is gated behind a user approval.
   */
  const boardConnectBlocks = boardConnectBlocksDef.server(
    async ({ fromBlockId, toBlockId, type, label }) => {
      if (fromBlockId === toBlockId) {
        return { ok: false, error: 'A block cannot connect to itself.' }
      }

      const [blocks, links] = await Promise.all([
        listBlocks(boardId),
        listLinks(boardId),
      ])
      const ids = new Set(blocks.map((b) => b.id))
      if (!ids.has(fromBlockId) || !ids.has(toBlockId)) {
        return {
          ok: false,
          error: `Unknown block id. Use exact ids from board_query_blocks (from=${fromBlockId}, to=${toBlockId}).`,
        }
      }

      if (connectionExists(links, fromBlockId, toBlockId, type)) {
        return {
          ok: false,
          error: `A "${type}" connection between these blocks already exists.`,
        }
      }

      const inserted = await insertLink(boardId, {
        id: crypto.randomUUID(),
        blockAId: fromBlockId,
        blockBId: toBlockId,
        type,
        label: label ?? null,
      })
      const row = inserted[0]
      if (!row) return { ok: false, error: 'Insert failed.' }
      changed(boardId, 'links')
      return { ok: true, id: row.id }
    },
  )

  /**
   * M16 — edit existing board content: replace text, set custom-card field
   * values, rename files/groups, and place or move blocks. Mutates the
   * database, so it is gated behind a user approval.
   */
  const boardEditBlocks = boardEditBlocksDef.server(async ({ edits }) => db.transaction(async tx => {
    const [blocks, types] = await Promise.all([
      listBlocks(boardId, tx),
      listTypes(boardId, tx),
    ])
    const byId = new Map(blocks.map((b) => [b.id, b]))

    const results: Array<{
      id: string
      ok: boolean
      changed?: string[]
      error?: string
    }> = []

    for (const edit of edits) {
      const block = byId.get(edit.id)
      if (!block) {
        results.push({ id: edit.id, ok: false, error: `Unknown block id "${edit.id}". Use an exact id from board_query_blocks.` })
        continue
      }

      const changed: string[] = []
      let data: BlockData = block.data

      if (edit.markdown !== undefined) {
        if (block.kind !== 'text') {
          results.push({ id: edit.id, ok: false, error: 'markdown can only be set on text blocks.' })
          continue
        }
        data = { ...data, markdown: edit.markdown } as TextBlockData
        changed.push('markdown')
      }

      if (edit.values !== undefined) {
        if (block.kind === 'file' || block.kind === 'file-group' || block.kind === 'text') {
          results.push({ id: edit.id, ok: false, error: 'values can only be set on a structured card of a custom type.' })
          continue
        }
        const objectData = data as BlockData & {
          schemaId: string
          values: Record<string, FieldValue>
        }
        const typeDef = types.find((t) => t.id === objectData.schemaId)
        if (!typeDef) {
          results.push({ id: edit.id, ok: false, error: 'This block\'s custom type no longer exists.' })
          continue
        }
        const nextValues: Record<string, FieldValue> = { ...objectData.values }
        for (const field of typeDef.fields) {
          if (edit.values[field.name] !== undefined) {
            nextValues[field.id] = edit.values[field.name]
          }
        }
        data = { ...objectData, values: nextValues }
        changed.push('values')
      }

      if (edit.name !== undefined) {
        const current = data as FileBlockData | FileGroupBlockData
        if (!('name' in current)) {
          results.push({ id: edit.id, ok: false, error: 'name can only be set on file blocks and file groups.' })
          continue
        }
        data = { ...current, name: edit.name }
        changed.push('name')
      }

      // Only rewrite the block data when a field actually changed — a
      // position-only edit shouldn't trigger a pointless UPDATE.
      if (changed.length > 0) {
        const updated = await updateBlock(boardId, edit.id, {
          data,
          updatedAt: new Date(),
        }, tx)
        if (!updated[0]) {
          results.push({ id: edit.id, ok: false, error: 'Update failed.' })
          continue
        }
      }

      if (edit.position !== undefined) {
        await upsertPlacement(boardId, {
          blockId: edit.id,
          positionX: edit.position.x,
          positionY: edit.position.y,
        }, tx)
        changed.push('position')
      }

      results.push({ id: edit.id, ok: true, changed })
    }

    assertBatchSucceeded(results)
    return { results }
  }).then(notifyCommit('blocks', 'placements')))

  const boardCreateFiles = boardCreateFilesDef.server(
    async ({ files: requested }) => {
      const results: Array<{
        ok: boolean
        id?: string
        name: string
        size?: number
        error?: string
      }> = []

      for (const file of requested) {
        if (!file.name.trim()) {
          results.push({ ok: false, name: file.name, error: 'File name is required.' })
          continue
        }
        if (!isInlineMime(file.mimeType)) {
          results.push({
            ok: false,
            name: file.name,
            error:
              `Cannot store "${file.mimeType}" inline. Supported: text/*, application/json, application/javascript, application/xml, and image/svg+xml (SVG renders as an image on the board).`,
          })
          continue
        }

        const size = Buffer.byteLength(file.content, 'utf8')
        if (size > 256 * 1024) {
          results.push({ ok: false, name: file.name, error: 'Inline file exceeds 256 KiB.' })
          continue
        }
        const data: FileBlockData = {
          kind: 'file',
          name: file.name,
          size,
          mimeType: file.mimeType,
          content: file.content,
        }
        const inserted = await insertBlock(boardId, {
          id: crypto.randomUUID(),
          kind: 'file',
          data,
        })
        const row = inserted[0]
        if (!row) {
          results.push({ ok: false, name: file.name, error: 'Insert failed.' })
          continue
        }
        changed(boardId, 'blocks')
        results.push({ ok: true, id: row.id, name: file.name, size })
      }

      return { results }
    },
  )

  /**
   * M16 — compose a native diagram: create one text block per node, lay them out
   * (longest-path layered, either left-to-right or top-to-bottom), place them on
   * the canvas, and connect them with typed links. Edges reference node indices.
   * Mutates the database, so it is gated behind a user approval.
   */
  const boardMakeDiagram = boardMakeDiagramDef.server(
    async ({ nodes, edges, direction }) => db.transaction(async tx => {
      if (!nodes.length) {
        return { anchor: { x: 0, y: 0 }, results: [], linksCreated: 0, error: { message: 'No nodes provided.' } }
      }

      // Anchor the diagram near existing placed content (fall back to the origin).
      const placements = await listPlacements(boardId, tx)
      let anchor = { x: 0, y: 0 }
      if (placements.length) {
        const total = placements.reduce(
          (acc, p) => ({ x: acc.x + p.positionX, y: acc.y + p.positionY }),
          { x: 0, y: 0 },
        )
        anchor = { x: Math.round(total.x / placements.length), y: Math.round(total.y / placements.length) }
      }

      const invalidEdges: string[] = []
      const validEdges: Array<{
        from: number
        to: number
        type?: ConnectionType
        label?: string | null
      }> = []
      const seen = new Set<string>()
      for (const edge of edges) {
        const inRange = edge.from >= 0 && edge.from < nodes.length && edge.to >= 0 && edge.to < nodes.length
        if (!inRange || edge.from === edge.to) {
          invalidEdges.push(`${edge.from} -> ${edge.to}`)
          continue
        }
        // Skip exact duplicates (same pair + same type) within one request so
        // the model can't create duplicate links between freshly-made nodes.
        const edgeKey = `${edge.from}|${edge.to}|${edge.type ?? 'depends-on'}`
        if (seen.has(edgeKey)) continue
        seen.add(edgeKey)
        validEdges.push({ from: edge.from, to: edge.to, type: edge.type, label: edge.label })
      }

      const layout = layoutDiagram({ nodes, edges: validEdges, direction }, anchor)

      // Create a text block + placement per node.
      const results: Array<{ index: number; id: string; position: { x: number; y: number } }> = []
      for (let index = 0; index < nodes.length; index++) {
        const data: TextBlockData = { kind: 'text', markdown: nodes[index].label }
        const blockId = crypto.randomUUID()
        const inserted = await insertBlock(boardId, { id: blockId, kind: 'text', data }, tx)
        const row = inserted[0]
        if (!row) throw new Error('Diagram block insert failed.')
        const position = layout.positions[index]
        const placed = await insertPlacement(boardId, {
          blockId,
          positionX: position.x,
          positionY: position.y,
        }, tx)
        if (!placed[0]) throw new Error('Diagram placement insert failed.')
        results.push({ index, id: blockId, position })
      }

      // Connect the valid edges.
      const idByIndex = new Map(results.map((r) => [r.index, r.id]))
      let linksCreated = 0
      for (const edge of validEdges) {
        const fromId = idByIndex.get(edge.from)
        const toId = idByIndex.get(edge.to)
        if (!fromId || !toId) continue
        const inserted = await insertLink(boardId, {
          id: crypto.randomUUID(),
          blockAId: fromId,
          blockBId: toId,
          type: edge.type ?? 'depends-on',
          label: edge.label ?? null,
        }, tx)
        if (!inserted[0]) throw new Error('Diagram connection insert failed.')
        linksCreated++
      }

      return {
        anchor,
        results,
        linksCreated,
        ...(invalidEdges.length
          ? { error: { invalidEdges, message: `${invalidEdges.length} edge(s) skipped: out-of-range or self-loop indices.` } }
          : {}),
      }
    }).then(notifyCommit('blocks', 'placements', 'links')),
  )

  const tools: AnyServerTool[] = [summary, query, traverse, boardContext]
  if (canEdit) {
    tools.push(
      boardCreateBlocks,
      boardConnectBlocks,
      boardEditBlocks,
      boardCreateFiles,
      boardMakeDiagram,
    )
  }
  return tools
}

const INLINE_TEXT_MIME_PREFIXES = ['text/', 'application/json', 'application/javascript', 'application/xml']

function isInlineMime(mimeType: string): boolean {
  const type = mimeType.trim().toLowerCase()
  return (
    INLINE_TEXT_MIME_PREFIXES.some((prefix) => type === prefix || type.startsWith(prefix)) ||
    type === 'image/svg+xml'
  )
}
