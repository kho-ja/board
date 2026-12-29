import { useCallback, useRef } from 'react'
import type { BoardExport } from '#/lib/board/json'
import type { useUndoRedo } from './useUndoRedo'
import type { Rect } from '#/lib/canvas/geometry'
import { resolveType } from '#/lib/board/connections'
import type { FileBlockData, FileGroupBlockData, ObjectBlockData, TextBlockData, ObservableLink, SchemaDef, ViewDef } from '#/types'
import type {
  ObservableBlock,
  ObservableMembership,
  ObservablePlacement,
} from '#/components/canvas/BlockShell'
import { computeBestAnchorPair, createBezierPath } from '#/lib/canvas/geometry'
import type { PngBlockInput, PngLinkCurve } from '#/lib/board/png'
import { blockTitle } from '#/components/canvas/BlockRenderer'
import { formatBytes } from '#/blocks/file/FileCard'
import type { Collections } from '#/collections'
/** Drop server-managed timestamps so imports get fresh ones on insert. */
function stripRowDates<T extends { createdAt?: unknown; updatedAt?: unknown }>(
  row: T,
): Omit<T, 'createdAt' | 'updatedAt'> {
  const copy = { ...row }
  delete copy.createdAt
  delete copy.updatedAt
  return copy
}


interface TransferOptions {
  collections: Collections
  blocks: ObservableBlock[]
  placements: ObservablePlacement[]
  memberships: ObservableMembership[]
  links: ObservableLink[]
  types: SchemaDef[]
  views: ViewDef[]
  byId: Map<string, ObservableBlock>
  membersByGroup: Map<string, ObservableBlock[]>
  getBlockRect: (id: string) => Rect | null
  notify: (message: string) => void
  runRecorded: ReturnType<typeof useUndoRedo>['runRecorded']
  setSelectedIds: (ids: Set<string>) => void
  setSelectedLinkId: (id: string | null) => void
}

export function useBoardTransfers({ blocks, placements, memberships, links, types, views, collections, byId, membersByGroup, getBlockRect, notify, runRecorded, setSelectedIds, setSelectedLinkId }: TransferOptions) {
  // M11 —Efull-board export / import / PNG snapshot.
  //
  // Import replaces the whole board so a file round-trips the exact state;
  // the previous board is captured for a one-step undo. The wipe set is read
  // from a ref at call time (not from the record-time closure) so undo/redo
  // always remove what is actually on the board when they run.
  const liveRowsRef = useRef({ blocks, placements, memberships, links, types, views })
  liveRowsRef.current = { blocks, placements, memberships, links, types, views }

  const replaceAllRows = useCallback(
    async (rows: BoardExport) => {
      const c = collections
      const current = liveRowsRef.current
      const wipeTxs = [
        ...current.links.map((l) => c.linksCollection.delete(l.id)),
        ...current.memberships.map((m) => c.membershipsCollection.delete(m.id)),
        ...current.placements.map((p) => c.placementsCollection.delete(p.blockId)),
        ...current.blocks.map((b) => c.blocksCollection.delete(b.id)),
        ...current.types.map((t) => c.typesCollection.delete(t.id)),
        ...current.views.map((v) => c.viewsCollection.delete(v.id)),
      ]
      await Promise.all(wipeTxs.map((t) => t.isPersisted.promise))
      // Parents before children: placements/memberships/links carry FKs to blocks.
      const parentTxs = [
        ...rows.blocks.map((b) => c.blocksCollection.insert(stripRowDates(b))),
        ...rows.types.map((t) => c.typesCollection.insert(stripRowDates(t))),
        ...rows.views.map((v) => c.viewsCollection.insert(stripRowDates(v))),
      ]
      await Promise.all(parentTxs.map((t) => t.isPersisted.promise))
      for (const p of rows.placements) {
        c.placementsCollection.insert({
          blockId: p.blockId,
          positionX: p.positionX,
          positionY: p.positionY,
        })
      }
      for (const m of rows.memberships) c.membershipsCollection.insert(stripRowDates(m))
      for (const l of rows.links) c.linksCollection.insert(stripRowDates(l))
    },
    [collections],
  )

  const handleExportJson = useCallback(async () => {
    const helpers = await import('#/lib/board/json').catch(() => null)
    if (!helpers) return notify('Could not load JSON export. Try again.')
    const { buildBoardExport, downloadJson, exportFilename } = helpers
    const payload = buildBoardExport({
      blocks: [...blocks],
      placements: [...placements],
      memberships: [...memberships],
      links: [...links],
      types: [...types],
      views: [...views],
    })
    downloadJson(exportFilename(), payload)
    notify(
      `Exported ${blocks.length} blocks, ${placements.length} placed, ${links.length} links.` +
        (blocks.some(b => 'storageKey' in b.data) ? ' Uploaded files are referenced only.' : ''),
    )
  }, [blocks, links, memberships, notify, placements, types, views])

  const handleImportBoardFile = useCallback(
    (file: File) => {
      void (async () => {
        let data: BoardExport
        try {
          const { parseBoardExport } = await import('#/lib/board/json')
          const parsed = parseBoardExport(JSON.parse(await file.text()))
          if (!parsed.ok) {
            notify(`Import failed: ${parsed.error}`)
            return
          }
          data = parsed.data
        } catch {
          notify('Import failed: that file is not valid board JSON.')
          return
        }
        const prev = liveRowsRef.current
        const involvesUploads = [...prev.blocks, ...data.blocks].some(
          b => b.kind === 'file' && 'storageKey' in b.data && b.data.storageKey,
        )
        if (involvesUploads && !window.confirm(
          'Replace this board? JSON contains file references only. Files from other boards or missing storage will be unavailable. Cleanup can delete originals removed by this import.',
        )) return
        const prevSnapshot: BoardExport = {
          app: 'kho-ja.board',
          version: 1,
          exportedAt: new Date().toISOString(),
          blocks: structuredClone(prev.blocks),
          placements: structuredClone(prev.placements),
          memberships: structuredClone(prev.memberships),
          links: structuredClone(prev.links),
          types: structuredClone(prev.types),
          views: structuredClone(prev.views),
        }
        runRecorded(
          `Import board (${data.blocks.length} blocks)`,
          () => void replaceAllRows(data),
          () => void replaceAllRows(prevSnapshot),
          () => void replaceAllRows(data),
        )
        setSelectedIds(new Set())
        setSelectedLinkId(null)
        notify(`Imported ${data.blocks.length} blocks, ${data.placements.length} placed.`)
      })()
    },
    [notify, replaceAllRows, runRecorded, setSelectedIds, setSelectedLinkId],
  )

  const handleExportPng = useCallback(() => {
    void (async () => {
      const pngBlocks: PngBlockInput[] = []
      for (const p of placements) {
        const rect = getBlockRect(p.blockId)
        const block = byId.get(p.blockId)
        if (!rect || !block) continue
        const data = block.data
        if (block.kind === 'text') {
          const text = data as TextBlockData
          pngBlocks.push({ rect, kind: 'text', title: '', body: text.markdown.split('\n') })
        } else if (block.kind === 'file') {
          const file = data as FileBlockData
          pngBlocks.push({
            rect,
            kind: 'file',
            title: file.name,
            subtitle: `${formatBytes(file.size)}${file.mimeType ? ` · ${file.mimeType}` : ''}`,
          })
        } else if (block.kind === 'file-group') {
          const group = data as FileGroupBlockData
          const members = membersByGroup.get(block.id) ?? []
          pngBlocks.push({
            rect,
            kind: 'file-group',
            title: group.name,
            subtitle: `${members.length} ${members.length === 1 ? 'file' : 'files'}`,
            body: members.map((m) => blockTitle(m, types)),
          })
        } else {
          const values = (data as ObjectBlockData).values ?? {}
          pngBlocks.push({
            rect,
            kind: block.kind,
            title: blockTitle(block, types),
            body: Object.entries(values).map(([k, v]) =>
              v === null || v === undefined ? `${k}: —` : `${k}: ${String(v)}`,
            ),
          })
        }
      }
      if (pngBlocks.length === 0) {
        notify('Nothing to export: the board is empty.')
        return
      }
      const pngLinks: PngLinkCurve[] = []
      for (const l of links) {
        const ra = getBlockRect(l.blockAId)
        const rb = getBlockRect(l.blockBId)
        if (!ra || !rb) continue
        const { start, end } = computeBestAnchorPair(ra, rb)
        pngLinks.push({
          d: createBezierPath(start, end),
          startX: start.x,
          startY: start.y,
          endX: end.x,
          endY: end.y,
          type: resolveType(l),
        })
      }
      const bounds = {
        minX: Math.min(...pngBlocks.map((b) => b.rect.x)),
        minY: Math.min(...pngBlocks.map((b) => b.rect.y)),
        maxX: Math.max(...pngBlocks.map((b) => b.rect.x + b.rect.width)),
        maxY: Math.max(...pngBlocks.map((b) => b.rect.y + b.rect.height)),
      }
      try {
        const { downloadBlob, pngFilename, renderBoardPng } = await import('#/lib/board/png')
        const blob = await renderBoardPng(pngBlocks, pngLinks, bounds)
        downloadBlob(blob, pngFilename())
        notify(`Exported PNG (${pngBlocks.length} blocks).`)
      } catch (e) {
        notify(`PNG export failed: ${e instanceof Error ? e.message : 'unknown error'}`)
      }
    })()
  }, [byId, getBlockRect, links, membersByGroup, notify, placements, types])
  return { handleExportJson, handleImportBoardFile, handleExportPng }
}
