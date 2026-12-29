import { Collaboration } from '#/components/canvas/Collaboration'
import { maxBytes } from '#/lib/files/policy'
import { uploadUrl } from '#/lib/files/files.functions'
import { useDraftLink } from '#/hooks/useDraftLink'
import { loadBoardList } from '#/lib/boards/board-list-query'
import { useBoardActions, BLOCK_WIDTH, BLOCK_HEIGHT, sizeForBlock, updateBlockData, updatePlacement } from '#/hooks/useBoardActions'
import { useLiveQuery } from '@tanstack/react-db'
const AskPanel = lazy(async () => ({ default: (await loadAsk()).AskPanel }))
const AIDrawer = lazy(async () => ({ default: (await loadDrawer()).AIDrawer }))
const SchemaCreator = lazy(async () => ({ default: (await loadSchema()).SchemaCreator }))
const SearchOverlay = lazy(async () => ({ default: (await import('#/components/canvas/SearchOverlay')).SearchOverlay }))
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute, redirect } from '@tanstack/react-router'

import { BlockShell } from '#/components/canvas/BlockShell'
import type {
  ObservableBlock,
  ObservableMembership,
  ObservablePlacement,
} from '#/components/canvas/BlockShell'
import type { DropTarget } from '#/components/canvas/BlockShell'
import { LiveLinks, useCanvasDrag } from '#/components/canvas/useCanvasDrag'
import { useBlockMeasurements } from '#/hooks/useBlockMeasurements'
import { lazy, Suspense } from 'react'
import { loadAsk, loadDrawer, loadSchema } from '#/components/canvas/panelLoaders'
import type { PortSide, Rect } from '#/lib/canvas/geometry'
import { useBoardTransfers } from '#/hooks/useBoardTransfers'
import {
  DEFAULT_CONNECTION_TYPE,
  connectionExists,
  resolveType,
} from '#/lib/board/connections'
import type { ConnectionType } from '#/types'
import { MiniMap } from '#/components/canvas/MiniMap'
import {
  alignTargets,
  distributeTargets,
  type AlignMode,
  type DistributeAxis,
  type SizedRect,
} from '#/lib/canvas/layout'
import { Canvas } from '#/components/canvas/Canvas'
import { ViewportProvider, useViewport } from '#/components/canvas/ViewportProvider'
import { ToolRail } from '#/components/canvas/ToolRail'
import type { Tool } from '#/components/canvas/tools'
import { makeFileBlock } from '#/blocks/file/makeFileBlock'
import { LeftDock } from '#/components/canvas/LeftDock'
import { Inspector } from '#/components/canvas/Inspector'
import { StatusBar } from '#/components/canvas/StatusBar'
import { TopBar } from '#/components/canvas/TopBar'
import { useElementSize } from '#/hooks/useElementSize'
import { useUndoRedo } from '#/hooks/useUndoRedo'
import {
  DEFAULT_VIEWPORT,
  rectFromWorldPoint,
  rectsOverlap,
  screenToWorld,
  visibleWorldRect,
  zoomAt,
} from '#/lib/canvas/transform'
import type { Vec, WorldRect } from '#/lib/canvas/transform'
import type {
  FieldValue,
  ObjectBlockData,
  ObservableLink,
  SchemaDef,
  ViewDef,
} from '#/types'
import type { Collections } from '#/collections'
import { getCollections } from '#/collections'
import { BoardAccessProvider } from '#/components/boards/BoardAccessProvider'
import { ShareDialog } from '#/components/boards/ShareDialog'
import { useBoardKeyboard } from '#/hooks/useBoardKeyboard'
import {
  canAdministerBoard,
  canEditBoard,
  type BoardRole,
} from '#/lib/boards/roles'
import { currentUserFn } from '#/lib/auth/auth.functions'
import { BOARD_NOT_FOUND } from '#/lib/boards/board-errors'

export const Route = createFileRoute('/boards/$boardId')({
  ssr: false,
  loader: async ({ params, context }) => {
    // The loader is the board's access check: an anonymous visitor is sent to
    // sign in, and a signed-in visitor who cannot see this board is sent back
    // to their board list.
    const user = await currentUserFn()
    if (!user) throw redirect({ to: '/login', search: { redirect: undefined } })

    const boards = await loadBoardList(context.queryClient, params.boardId)
    const board = boards.find((candidate) => candidate.id === params.boardId)
    if (!board) throw redirect({ to: '/boards', search: { error: BOARD_NOT_FOUND } })

    const collections = getCollections(context.queryClient, board.id)
    await Promise.all([
      collections.blocksCollection.preload(),
      collections.placementsCollection.preload(),
      collections.membershipsCollection.preload(),
      collections.typesCollection.preload(),
      collections.linksCollection.preload(),
      collections.viewsCollection.preload(),
    ])
    return { board }
  },
  component: BoardPage,
})

const FILE_COLUMN = BLOCK_WIDTH + 20
const FILE_ROW = 280

function BoardPage() {
  const { board } = Route.useLoaderData()
  const { queryClient } = Route.useRouteContext()

  // One set of collections per board: they query this board only, and are
  // cached per board so switching back and forth keeps the data warm.
  const collections = useMemo(
    () => getCollections(queryClient, board.id),
    [queryClient, board.id],
  )

  const { data: blocks } = useLiveQuery({
    query: (q) => q.from({ block: collections.blocksCollection }),
  })

  const { data: placements } = useLiveQuery({
    query: (q) => q.from({ placement: collections.placementsCollection }),
  })

  const { data: memberships } = useLiveQuery({
    query: (q) => q.from({ membership: collections.membershipsCollection }),
  })

  const { data: types } = useLiveQuery({
    query: (q) => q.from({ type: collections.typesCollection }),
  })

  const { data: links } = useLiveQuery({
    query: (q) => q.from({ link: collections.linksCollection }),
  })

  const { data: views } = useLiveQuery({
    query: (q) => q.from({ view: collections.viewsCollection }),
  })

  const placedIds = useMemo(() => new Set(placements.map((p) => p.blockId)), [placements])
  const unplaced = useMemo(
    () => blocks.filter((block) => !placedIds.has(block.id)),
    [blocks, placedIds],
  )

  return (
    <ViewportProvider>
      <Board
        blocks={blocks}
        placements={placements}
        memberships={memberships}
        links={links}
        unplaced={unplaced}
        types={types}
        views={views}
        collections={collections}
        boardId={board.id}
        role={board.role}
      />
    </ViewportProvider>
  )
}

interface BoardProps {
  blocks: ObservableBlock[]
  placements: ObservablePlacement[]
  memberships: ObservableMembership[]
  links: ObservableLink[]
  unplaced: ObservableBlock[]
  types: SchemaDef[]
  views: ViewDef[]
  collections: Collections
  boardId: string
  role: BoardRole
}

function Board({ blocks, placements, memberships, links, unplaced, types, views, collections, boardId, role }: BoardProps) {
  const queryClient = useQueryClient()
  const { ref: containerRef, width, height } = useElementSize<HTMLDivElement>()
  const { viewport, setViewport } = useViewport()
  // A viewer gets a read-only board: the server rejects their writes too, so
  // this only keeps the UI from offering what would fail.
  const canEdit = canEditBoard(role)
  const canAdminister = canAdministerBoard(role)
  const [sharingBoardId, setSharingBoardId] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('move')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null)
  // M13 —Econnection type chosen in the picker while the Connector tool is
  // active; default (and symmetric fallback) is `related-to`.
  const [pendingLinkType, setPendingLinkType] = useState<ConnectionType>(DEFAULT_CONNECTION_TYPE)
  const byId = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks])
  const { measuredSizes, register, elements } = useBlockMeasurements(byId)
  const placementMap = useMemo(() => new Map(placements.map(p => [p.blockId, p])), [placements])
  const [draftLink, setDraftLink] = useDraftLink(placementMap)
  const { drag, handleDragMove, clearDrag } = useCanvasDrag(elements, placementMap, selectedIds)
  const [dockTab, setDockTab] = useState<'layers' | 'assets' | 'types'>('layers')
  const [aiOpen, setAiOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [miniMapOpen, setMiniMapOpen] = useState(true)
  const [spaceHeld, setSpaceHeld] = useState(false)
  const [activeDrop, setActiveDrop] = useState<DropTarget | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const notify = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimerRef.current != null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null
      setNotice(null)
    }, 4000)
  }, [])
  useEffect(
    () => () => {
      if (noticeTimerRef.current != null) window.clearTimeout(noticeTimerRef.current)
    },
    [],
  )
  const forcePan = tool === 'hand' || spaceHeld
  const { runRecorded, undo, redo } = useUndoRedo()

  const typesById = useMemo(
    () => new Map(types.map((t) => [t.id, t])),
    [types],
  )

  const [schemaCreatorOpen, setSchemaCreatorOpen] = useState(false)
  const [schemaToEdit, setSchemaToEdit] = useState<SchemaDef | null>(null)
  const schemaCreatorTriggerRef = useRef<HTMLElement | null>(null)

  const handleOpenSchemaCreator = useCallback((schema?: SchemaDef) => {
    const active = document.activeElement
    schemaCreatorTriggerRef.current =
      active instanceof HTMLElement ? active : null
    setSchemaToEdit(schema ?? null)
    setSchemaCreatorOpen(true)
  }, [])

  const handleCloseSchemaCreator = useCallback(() => {
    setSchemaCreatorOpen(false)
    setSchemaToEdit(null)
    const trigger = schemaCreatorTriggerRef.current
    schemaCreatorTriggerRef.current = null
    if (trigger?.isConnected) {
      requestAnimationFrame(() => {
        trigger.focus()
      })
    }
  }, [])

  const handleSaveSchema = useCallback(
    (schema: SchemaDef) => {
      const existing = types.find((t) => t.id === schema.id)
      if (existing) {
        runRecorded(
          `Update type ${schema.name}`,
          () => {
            collections.typesCollection.update(schema.id, (draft) => {
              draft.name = schema.name
              draft.fields = schema.fields
              draft.defaultView = schema.defaultView
            })
          },
          () => {
            collections.typesCollection.update(schema.id, (draft) => {
              draft.name = existing.name
              draft.fields = existing.fields
              draft.defaultView = existing.defaultView
            })
          },
          () => {
            collections.typesCollection.update(schema.id, (draft) => {
              draft.name = schema.name
              draft.fields = schema.fields
              draft.defaultView = schema.defaultView
            })
          },
        )
      } else {
        runRecorded(
          `Create type ${schema.name}`,
          () => {
            collections.typesCollection.insert(schema)
          },
          () => {
            collections.typesCollection.delete(schema.id)
          },
          () => {
            collections.typesCollection.insert(schema)
          },
        )
      }
    },
    [collections, runRecorded, types],
  )

  const handleDeleteType = useCallback(
    (typeId: string) => {
      const target = types.find((t) => t.id === typeId)
      if (!target) return
      runRecorded(
        `Delete type ${target.name}`,
        () => {
          collections.typesCollection.delete(typeId)
        },
        () => {
          collections.typesCollection.insert(target)
        },
        () => {
          collections.typesCollection.delete(typeId)
        },
      )
    },
    [collections, runRecorded, types],
  )



  const visibleRect = useMemo<WorldRect | null>(
    () => (width > 0 && height > 0 ? visibleWorldRect(viewport, width, height) : null),
    [viewport, width, height],
  )

  const placementRect = useCallback((placement: ObservablePlacement, block: ObservableBlock) => {
    const { width, height } = measuredSizes.get(block.id) ?? sizeForBlock(block.kind)
    return rectFromWorldPoint({ x: placement.positionX, y: placement.positionY }, width, height)
  }, [measuredSizes])

  const placedBlocks = useMemo(() => {
    const placed = placements
      .map((placement) => ({ placement, block: byId.get(placement.blockId) }))
      .filter(
        (entry): entry is { placement: ObservablePlacement; block: ObservableBlock } =>
          !!entry.block,
      )
    if (!visibleRect) return placed
    return placed.filter(({ placement, block }) =>
      rectsOverlap(
        visibleRect,
        placementRect(placement, block),
      ),
    )
  }, [byId, placementRect, placements, visibleRect])

  const unplacedBlockIds = useMemo(
    () => new Set(unplaced.map((b) => b.id)),
    [unplaced],
  )

  const membersByGroup = useMemo(() => {
    const map = new Map<string, ObservableBlock[]>()
    for (const membership of memberships) {
      const member = byId.get(membership.memberId)
      if (!member) continue
      const list = map.get(membership.groupId)
      if (list) list.push(member)
      else map.set(membership.groupId, [member])
    }
    return map
  }, [byId, memberships])
  const selectedBlocks = useMemo(
    () =>
      placements
        .map((placement) => ({ placement, block: byId.get(placement.blockId) }))
        .filter(
          (
            entry,
          ): entry is { placement: ObservablePlacement; block: ObservableBlock } =>
            !!entry.block && selectedIds.has(entry.block.id),
        ),
    [byId, placements, selectedIds],
  )

  const onSelectLink = useCallback((id: string | null) => {
    setSelectedLinkId(id)
    if (id) setSelectedIds(new Set())
  }, [])

  const selectOnly = useCallback((id: string) => {
    setSelectedLinkId(null)
    setSelectedIds(new Set([id]))
  }, [])

  const toggleSelect = useCallback((id: string) => {
    setSelectedLinkId(null)
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Reveal the selected element on the canvas: if a single placed block is
  // selected and it sits outside the visible area (so it would otherwise be
  // culled and give no reaction), pan the board to bring it into view.
  useEffect(() => {
    if (selectedIds.size !== 1 || !visibleRect || width <= 0 || height <= 0) return
    const id = Array.from(selectedIds)[0]
    const placement = placementMap.get(id)
    const block = byId.get(id)
    if (!placement || !block) return
    const size = sizeForBlock(block.kind)
    const rect = rectFromWorldPoint(
      { x: placement.positionX, y: placement.positionY },
      size.width,
      size.height,
    )
    if (rectsOverlap(visibleRect, rect)) return
    const cx = rect.minX + size.width / 2
    const cy = rect.minY + size.height / 2
    setViewport({
      scale: viewport.scale,
      offset: {
        x: width / 2 - cx * viewport.scale,
        y: height / 2 - cy * viewport.scale,
      },
    })
  }, [
    selectedIds,
    placementMap,
    byId,
    visibleRect,
    viewport.scale,
    width,
    height,
    setViewport,
  ])

  const viewCenter = useCallback((): Vec => {
    if (width <= 0 || height <= 0) {
      return screenToWorld(viewport, { x: 80, y: 80 })
    }
    return screenToWorld(viewport, { x: width / 2, y: height / 2 })
  }, [height, viewport, width])

  const handleCreateInstance = useCallback(
    (schemaId: string) => {
      const typeDef = types.find((t) => t.id === schemaId)
      if (!typeDef) return
      const blockId = crypto.randomUUID()
      const center = viewCenter()
      const size = sizeForBlock(schemaId)
      const newBlock: ObservableBlock = {
        id: blockId,
        kind: schemaId,
        data: {
          kind: schemaId,
          schemaId,
          values: {},
        },
        schemaVersion: '1',
      }
      const newPlacement: ObservablePlacement = {
        blockId,
        positionX: Math.round(center.x - size.width / 2),
        positionY: Math.round(center.y - size.height / 2),
      }

      runRecorded(
        `Add ${typeDef.name}`,
        () => {
          const tx = collections.blocksCollection.insert(newBlock)
          void tx.isPersisted.promise.then(() => {
            collections.placementsCollection.insert(newPlacement)
          })
        },
        () => {
          collections.placementsCollection.delete(blockId)
          collections.blocksCollection.delete(blockId)
        },
        () => {
          const tx = collections.blocksCollection.insert(newBlock)
          void tx.isPersisted.promise.then(() => {
            collections.placementsCollection.insert(newPlacement)
          })
        },
      )
      setTool('move')
      setSelectedIds(new Set([blockId]))
    },
    [collections, runRecorded, types, viewCenter],
  )

  const handleUpdateObjectValues = useCallback(
    (blockId: string, values: Record<string, FieldValue>) => {
      const block = byId.get(blockId)
      if (!block) return
      const prevData = block.data as ObjectBlockData
      const nextData: ObjectBlockData = {
        ...prevData,
        values,
      }

      runRecorded(
        'Edit field values',
        () => {
          updateBlockData(collections, blockId, nextData)
        },
        () => {
          updateBlockData(collections, blockId, prevData)
        },
        () => {
          updateBlockData(collections, blockId, nextData)
        },
      )
    },
    [byId, collections, runRecorded],
  )



  const getBlockRect = useCallback(
    (blockId: string): Rect | null => {
      const placement = placementMap.get(blockId)
      if (!placement) return null
      const block = byId.get(blockId)
      const kind = block?.kind ?? ''
      const size = sizeForBlock(kind)
      return { x: placement.positionX, y: placement.positionY, ...(measuredSizes.get(blockId) ?? size) }
    },
    [byId, measuredSizes, placementMap],
  )

  const handleCreateLink = useCallback(
    (blockAId: string, blockBId: string, type: ConnectionType = pendingLinkType) => {
      if (blockAId === blockBId) return
      // Typed connections (M13): dedupe by semantic identity —E`related-to`
      // matches regardless of draw order, directed types keep orientation,
      // and multiple distinct types between a pair are always allowed.
      if (connectionExists(links, blockAId, blockBId, type)) return

      const id = crypto.randomUUID()
      const link: ObservableLink = {
        id,
        blockAId,
        blockBId,
        type,
        label: null,
        createdAt: new Date(),
      }

      runRecorded(
        `Connect blocks (${type})`,
        () => {
          collections.linksCollection.insert(link)
        },
        () => {
          collections.linksCollection.delete(id)
        },
        () => {
          collections.linksCollection.insert(link)
        },
      )
      setSelectedLinkId(id)
      setSelectedIds(new Set())
    },
    [collections, links, pendingLinkType, runRecorded],
  )

  const handleDeleteLink = useCallback(
    (linkId: string) => {
      const target = links.find((l) => l.id === linkId)
      if (!target) return
      runRecorded(
        'Delete connection',
        () => {
          collections.linksCollection.delete(linkId)
        },
        () => {
          collections.linksCollection.insert(target)
        },
        () => {
          collections.linksCollection.delete(linkId)
        },
      )
      setSelectedLinkId((prev) => (prev === linkId ? null : prev))
    },
    [collections, links, runRecorded],
  )

  const handleUpdateLinkType = useCallback(
    (linkId: string, type: ConnectionType) => {
      const target = links.find((l) => l.id === linkId)
      if (!target || target.type === type) return
      const prev = resolveType(target)
      const set = (next: ConnectionType) => {
        collections.linksCollection.update(linkId, (draft) => {
          draft.type = next
        })
      }
      runRecorded(
        `Change connection type to ${type}`,
        () => set(type),
        () => set(prev),
        () => set(type),
      )
    },
    [collections, links, runRecorded],
  )

  const handleUpdateLinkLabel = useCallback(
    (linkId: string, label: string) => {
      const target = links.find((l) => l.id === linkId)
      if (!target || (target.label ?? '') === label) return
      const prev = target.label ?? null
      const set = (next: string | null) => {
        collections.linksCollection.update(linkId, (draft) => {
          draft.label = next
        })
      }
      runRecorded(
        'Edit connection label',
        () => set(label),
        () => set(prev),
        () => set(label),
      )
    },
    [collections, links, runRecorded],
  )

  const handleConnectClick = useCallback(
    (blockId: string, restart = false) => {
      if (restart || !draftLink) {
        const rect = getBlockRect(blockId)
        const center = rect
          ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
          : viewCenter()
        setDraftLink({ fromBlockId: blockId, currentPos: center })
      } else {
        if (draftLink.fromBlockId !== blockId) {
          handleCreateLink(draftLink.fromBlockId, blockId)
        }
        setDraftLink(null)
      }
    },
    [draftLink, getBlockRect, handleCreateLink, setDraftLink, viewCenter],
  )

  const handleStartConnect = useCallback(
    (blockId: string, _side: PortSide, screenPos: Vec) => {
      const rect = containerRef.current?.getBoundingClientRect()
      const worldPos = rect
        ? screenToWorld(viewport, { x: screenPos.x - rect.left, y: screenPos.y - rect.top })
        : viewCenter()
      setDraftLink({ fromBlockId: blockId, currentPos: worldPos })
    },
    [containerRef, setDraftLink, viewCenter, viewport],
  )

  useEffect(() => {
    if (!draftLink) return

    const onPointerMove = (e: PointerEvent) => {
      const rect = containerRef.current?.getBoundingClientRect()
      if (!rect) return
      const worldPos = screenToWorld(viewport, {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      })
      setDraftLink((prev) => (prev ? { ...prev, currentPos: worldPos } : null))
    }

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return
      const target = (e.target as HTMLElement | null)?.closest?.('[data-block-id]')
      const targetId = target?.getAttribute('data-block-id')
      if (targetId && targetId !== draftLink.fromBlockId) {
        handleCreateLink(draftLink.fromBlockId, targetId)
        setDraftLink(null)
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [containerRef, draftLink, handleCreateLink, setDraftLink, viewport])

  const selectedLink = useMemo(() => {
    if (!selectedLinkId) return null
    const link = links.find((l) => l.id === selectedLinkId)
    if (!link) return null
    return {
      link,
      blockA: byId.get(link.blockAId),
      blockB: byId.get(link.blockBId),
    }
  }, [byId, links, selectedLinkId])

  const {
    handleDragEnd,
    commitText,
    addTextAt,
    placeBlockAt,
    handlePlaceAsset,
    createGroup,
    handleDropBlockOnGroup,
    handleRemoveFromGroup,
    handleGroupViewChange,
    handleBlockViewChange,
    handleRenameGroup,
    handleUnplaceBlocks,
    handleDuplicate,
    handleUnplace,
    handleDeleteGroup,
    handleDeleteBlock,
    handleDeleteBlocks,
  } = useBoardActions({
    selectedIds, placementMap, clearDrag, collections, runRecorded, byId,
    blocks, memberships, links, selectedLinkId, setSelectedIds,
    setSelectedLinkId, setTool, viewCenter, viewport, containerRef,
  })

  const handleUpdatePosition = (blockId: string, x: number, y: number) => {
    const existing = placementMap.get(blockId)
    if (!existing) return
    const prevX = existing.positionX
    const prevY = existing.positionY
    runRecorded(
      'Set position',
      () => void updatePlacement(collections, blockId, x, y),
      () => void updatePlacement(collections, blockId, prevX, prevY),
      () => void updatePlacement(collections, blockId, x, y),
    )
  }

  // M10 —Ealignment & distribution for the current multi-selection, each as a
  // single batched undo/redo action. No-ops (fewer than 2 placed blocks, or
  // nothing would move) record nothing.
  const selectedRects = useCallback(() => {
    const rects: SizedRect[] = []
    for (const id of selectedIds) {
      const rect = getBlockRect(id)
      if (rect) rects.push({ id, ...rect })
    }
    return rects
  }, [getBlockRect, selectedIds])

  const commitMoveTargets = useCallback(
    (label: string, targets: { id: string; x: number; y: number }[]) => {
      const moves: { id: string; prevX: number; prevY: number; nextX: number; nextY: number }[] = []
      for (const t of targets) {
        const p = placementMap.get(t.id)
        if (!p) continue
        if (p.positionX === t.x && p.positionY === t.y) continue
        moves.push({ id: t.id, prevX: p.positionX, prevY: p.positionY, nextX: t.x, nextY: t.y })
      }
      if (moves.length === 0) return
      runRecorded(
        label,
        () => {
          for (const m of moves) {
            collections.placementsCollection.update(m.id, (draft) => {
              draft.positionX = m.nextX
              draft.positionY = m.nextY
            })
          }
        },
        () => {
          for (const m of moves) {
            collections.placementsCollection.update(m.id, (draft) => {
              draft.positionX = m.prevX
              draft.positionY = m.prevY
            })
          }
        },
        () => {
          for (const m of moves) {
            collections.placementsCollection.update(m.id, (draft) => {
              draft.positionX = m.nextX
              draft.positionY = m.nextY
            })
          }
        },
      )
    },
    [collections, placementMap, runRecorded],
  )

  const handleAlignSelected = useCallback(
    (mode: AlignMode) => {
      const rects = selectedRects()
      if (rects.length < 2) return
      commitMoveTargets(`Align ${mode}`, alignTargets(rects, mode))
    },
    [commitMoveTargets, selectedRects],
  )

  const handleDistributeSelected = useCallback(
    (axis: DistributeAxis) => {
      const rects = selectedRects()
      if (rects.length < 3) return
      commitMoveTargets(
        axis === 'x' ? 'Distribute horizontally' : 'Distribute vertically',
        distributeTargets(rects, axis),
      )
    },
    [commitMoveTargets, selectedRects],
  )

  const { handleExportJson, handleImportBoardFile, handleExportPng } = useBoardTransfers({ blocks, placements, memberships, links, types, views, collections, byId, membersByGroup, getBlockRect, notify, runRecorded, setSelectedIds, setSelectedLinkId })

  // M14 —Ejump to a search result: pan the viewport so the block is centered
  // (kept at the current zoom), select it, and clear the palette. Unplaced
  // blocks are placed at the view center first.
  const focusBlock = useCallback(
    (blockId: string) => {
      setSearchOpen(false)
      const block = byId.get(blockId)
      if (!block) return
      const placement = placementMap.get(blockId)
      if (!placement) {
        void placeBlockAt(blockId, viewCenter())
        return
      }
      if (width > 0 && height > 0) {
        const size = sizeForBlock(block.kind)
        const cx = placement.positionX + size.width / 2
        const cy = placement.positionY + size.height / 2
        setViewport({
          scale: viewport.scale,
          offset: {
            x: width / 2 - cx * viewport.scale,
            y: height / 2 - cy * viewport.scale,
          },
        })
      }
      selectOnly(blockId)
    },
    [byId, placeBlockAt, placementMap, selectOnly, setViewport, viewCenter, viewport.scale, width, height],
  )

  // Cascade-import dropped/picked files as stored `file` blocks, each
  // auto-placed on a preview-sized grid anchored at `anchor`. Anchor for drops
  // is the drop point; the picker leaves a margin inside the canvas.
  // Each file's placement is inserted only after its block row has committed
  // (await) so the placements FK never races the blocks write.
  const importFiles = useCallback(
    async (files: File[], anchor: Vec, intoGroup?: string | null) => {
      if (!files.length) return
      if (files.some(file => file.size > maxBytes)) {
        notify('Maximum file size is 25 MiB. No files were uploaded.')
        return
      }
      const columns = Math.max(1, Math.min(5, Math.floor(width / viewport.scale / FILE_COLUMN)))
      const created = []
      let failure = ''
      try {
        for (const [index, file] of files.entries()) {
          notify(`Uploading ${index + 1} of ${files.length}…`)
          const url = await uploadUrl({ data: { board: boardId } })
          const response = await fetch(url, { method: 'PUT', body: file })
          if (response.status === 507) throw new Error('Board file quota reached.')
          if (!response.ok) throw new Error('Could not store ' + file.name)
          const id = crypto.randomUUID()
          const metadata = makeFileBlock(file)
          const { storageKey, sha256, previewType } = await response.json()
          created.push({
            block: {
              id, kind: metadata.kind, schemaVersion: '1',
              data: { ...metadata.data, storageKey, sha256, previewType },
            },
            placement: {
              blockId: id,
              positionX: Math.round(anchor.x - BLOCK_WIDTH / 2 + (index % columns) * FILE_COLUMN),
              positionY: Math.round(anchor.y - BLOCK_HEIGHT / 2 + Math.floor(index / columns) * FILE_ROW),
            },
            membership: intoGroup ? { id: crypto.randomUUID(), groupId: intoGroup, memberId: id } : null,
          })
        }
      } catch (error) {
        failure = error instanceof Error ? error.message : 'File upload failed.'
        if (!created.length) {
          notify(failure)
          return
        }
      }

      const rows = created.slice()
      const members = rows.flatMap(({ membership }) => membership ? [membership] : [])
      let generation = 0
      const apply = () => {
        const attempt = ++generation
        const tx = collections.blocksCollection.insert(rows.map(({ block }) => block))
        void tx.isPersisted.promise.then(() => {
          if (generation !== attempt) return
          collections.placementsCollection.insert(rows.map(({ placement }) => placement))
          if (members.length) collections.membershipsCollection.insert(members)
          if (!intoGroup) setSelectedIds(new Set([rows[0].block.id]))
          notify(failure
            ? `Imported ${rows.length} of ${files.length}. ${failure}`
            : `Imported ${rows.length} file${rows.length === 1 ? '' : 's'}.`)
        }).catch(() => notify('Could not save imported files.'))
      }
      runRecorded(intoGroup ? 'Add files to group' : 'Import files', apply, () => {
        generation++
        for (const m of members) {
          if (collections.membershipsCollection.has(m.id)) collections.membershipsCollection.delete(m.id)
        }
        for (const { block } of rows) {
          if (collections.placementsCollection.has(block.id)) collections.placementsCollection.delete(block.id)
          if (collections.blocksCollection.has(block.id)) collections.blocksCollection.delete(block.id)
        }
      }, apply)
    },
    [boardId, collections, notify, runRecorded, viewport.scale, width],
  )

  const pickFiles = useCallback(
    (files: File[]) => {
      importFiles(files, screenToWorld(viewport, {
        x: 16 + BLOCK_WIDTH * viewport.scale / 2,
        y: 16 + BLOCK_HEIGHT * viewport.scale / 2,
      }))
    },
    [importFiles, viewport],
  )

  const onImportFiles = useCallback(
    (files: File[], anchor: Vec) => importFiles(files, anchor),
    [importFiles],
  )

  const handleDropFilesOnGroup = useCallback(
    (groupId: string, files: File[], dropPoint: Vec) => {
      const rect = containerRef.current?.getBoundingClientRect()
      if (!rect) return
      const anchor = screenToWorld(viewport, {
        x: dropPoint.x - rect.left,
        y: dropPoint.y - rect.top,
      })
      void importFiles(files, anchor, groupId)
    },
    [containerRef, importFiles, viewport],
  )

  const findGroupAt = useCallback(
    (world: Vec, excludeBlockId: string): ObservableBlock | null => {
      for (const { block, placement } of placedBlocks) {
        if (block.id === excludeBlockId) continue
        if (block.kind !== 'file-group') continue
        const { width: w, height: h } = sizeForBlock(block.kind)
        if (
          world.x >= placement.positionX &&
          world.x <= placement.positionX + w &&
          world.y >= placement.positionY &&
          world.y <= placement.positionY + h
        ) {
          return block
        }
      }
      return null
    },
    [placedBlocks],
  )

  const computeDropTarget = useCallback(
    (world: Vec, _client: Vec, blockId: string): DropTarget | null => {
      const block = byId.get(blockId)
      if (!block || block.kind !== 'file') return null
      const group = findGroupAt(world, blockId)
      return group ? { type: 'group', groupId: group.id } : null
    },
    [byId, findGroupAt],
  )

  const onDropTargetChange = useCallback((target: DropTarget | null) => {
    setActiveDrop(prev => prev?.groupId === target?.groupId ? prev : target)
  }, [])

  const zoomAtCenter = (factor: number) => {
    if (width <= 0 || height <= 0) return
    setViewport(zoomAt(viewport, { x: width / 2, y: height / 2 }, factor))
  }

  useBoardKeyboard({
    canEdit,
    hasDraftLink: draftLink !== null,
    selectedLinkId,
    selectedIds,
    aiOpen,
    undo,
    redo,
    toggleSearch: () => setSearchOpen((prev) => !prev),
    toggleAi: () => setAiOpen((open) => !open),
    setSpaceHeld,
    setTool,
    toggleAssetsTab: () =>
      setDockTab((prev) => (prev === 'assets' ? 'layers' : 'assets')),
    toggleMiniMap: () => setMiniMapOpen((prev) => !prev),
    clearDraftLink: () => setDraftLink(null),
    clearSelectedLink: () => setSelectedLinkId(null),
    closeAi: () => setAiOpen(false),
    clearSelection: () => setSelectedIds(new Set()),
    deleteLink: handleDeleteLink,
    unplaceBlocks: handleUnplaceBlocks,
    pasteFiles: (files: File[]) => {
      const center = viewCenter()
      void importFiles(files, center)
    },
    pasteText: (text: string) => {
      const center = viewCenter()
      void addTextAt(center, text)
    },
  })

  const onPress = useCallback(
    (world: Vec) => {
      if (canEdit && tool === 'text') {
        void addTextAt(world)
      }
    },
    [addTextAt, canEdit, tool],
  )

  // M12 —Eoverview dots share the link layer's live rects, so they track
  // content (and drags) exactly.
  const miniItems = useMemo(
    () =>
      placements.flatMap((p) => {
        const rect = getBlockRect(p.blockId)
        return rect ? [{ id: p.blockId, rect, selected: selectedIds.has(p.blockId) }] : []
      }),
    [getBlockRect, placements, selectedIds],
  )

  // Marquee box-selection: a drag on empty canvas with the Move tool selects
  // every block whose placement rect intersects the dragged rectangle. A click
  // (no drag) reports `null`, which clears the selection.
  const onMarquee = useCallback(
    (world: WorldRect | null) => {
      setSelectedLinkId(null)
      if (!world) {
        setSelectedIds(new Set())
        return
      }
      const next = new Set<string>()
      for (const placement of placements) {
        const block = byId.get(placement.blockId)
        if (!block) continue
        if (
          rectsOverlap(
            world,
            placementRect(placement, block),
          )
        ) {
          next.add(placement.blockId)
        }
      }
      setSelectedIds(next)
    },
    [byId, placementRect, placements],
  )

  return (
    <BoardAccessProvider boardId={boardId} role={role}>
      <div className="board-shell">
        <TopBar
          onPickFiles={pickFiles}
          onCreateGroup={() => void createGroup()}
          onCreateType={() => handleOpenSchemaCreator()}
          onExportJson={handleExportJson}
          onImportBoardFile={handleImportBoardFile}
          onExportPng={handleExportPng}
          onShare={canAdminister ? () => setSharingBoardId(boardId) : undefined}
          boardId={boardId}
          canEdit={canEdit}
        />
      <div className="board-main">
        <ToolRail
          tool={tool}
          onSelect={(next) => {
            setTool(next)
            // Picking a tool means "back to the board": Ask takes over the left
            // panel, so leaving it open hides the dock behind a stale chat.
            setAiOpen(false)
          }}
          connectionType={pendingLinkType}
          onConnectionTypeChange={setPendingLinkType}
          aiOpen={aiOpen}
          onToggleAI={() => setAiOpen((open) => !open)}
          canEdit={canEdit}
        />
        {aiOpen ? (
          <Suspense fallback={<span role="status">Loading…</span>}>
          <AIDrawer onClose={() => setAiOpen(false)}>
            {/* Keyed by board: Ask conversations are board-scoped, so
                switching boards must start the panel over on the new
                board's threads rather than carrying the old transcript
                (and the old board's content) across. */}
            <AskPanel
              key={boardId}
              boardId={boardId}
              onFocusBlock={focusBlock}
            />
          </AIDrawer>
      </Suspense>
        ) : (
          <LeftDock
          placed={placements.map((placement) => ({
            placement,
            block: byId.get(placement.blockId),
          })).filter(
            (entry): entry is { placement: ObservablePlacement; block: ObservableBlock } =>
              !!entry.block,
          )}
          unplaced={unplaced}
          types={types}
          selectedIds={selectedIds}
          activeTab={dockTab}
          onTabChange={setDockTab}
          onSelect={selectOnly}
          onPlaceAsset={handlePlaceAsset}
          onDeleteAsset={handleDeleteBlock}
          onPickFiles={pickFiles}
          onOpenSchemaCreator={handleOpenSchemaCreator}
          onCreateInstance={handleCreateInstance}
          onDeleteType={handleDeleteType}
          />
        )}
        <div className="canvas-area">
          <Canvas
            containerRef={containerRef}
            className="canvas-board"
            tool={tool}
            forcePan={forcePan}
            onPress={onPress}
            onMarquee={onMarquee}
            onImportFiles={onImportFiles}
            onPlaceBlockAt={placeBlockAt}
            onRemoveFromGroup={handleRemoveFromGroup}
          >
            <Collaboration key={boardId} board={boardId} container={containerRef} selected={selectedIds}
              getRect={getBlockRect} drag={drag} viewport={viewport} />
            <LiveLinks drag={drag}
              links={links}
              getBlockRect={getBlockRect}
              selectedLinkId={selectedLinkId}
              hoveredLinkId={hoveredLinkId}
              onSelectLink={onSelectLink}
              onHoverLink={setHoveredLinkId}
              pendingLinkType={pendingLinkType}
              draftLink={draftLink}
            />
            {placedBlocks.map(({ placement, block }) => (
              <BlockShell
                key={block.id}
                block={block}
                placement={placement}
                schema={
                  typesById.get(block.kind) ??
                  typesById.get((block.data as ObjectBlockData).schemaId)
                }
                tool={tool}
                isConnecting={draftLink !== null}
                isConnectSource={draftLink?.fromBlockId === block.id}
                onDuplicate={handleDuplicate}
                onUnplace={handleUnplace}
                onDeleteBlock={handleDeleteBlock}
                onConnectClick={handleConnectClick}
                onStartConnect={handleStartConnect}
                onDragMove={handleDragMove}
                register={register}
                onDragEnd={handleDragEnd}
                onDragCancel={clearDrag}
                onCommitText={commitText}
                onSelect={selectOnly}
                onToggleSelect={toggleSelect}
                selected={selectedIds.has(block.id)}
                inMultiSelection={selectedIds.size > 1}
                members={membersByGroup.get(block.id)}
                onGroupViewChange={handleGroupViewChange}
                onBlockViewChange={handleBlockViewChange}
                onMemberClick={selectOnly}
                onDropFilesOnGroup={handleDropFilesOnGroup}
                computeDropTarget={computeDropTarget}
                onDropTargetChange={onDropTargetChange}
                onDropBlockOnGroup={handleDropBlockOnGroup}
                isGroupDropTarget={
                  activeDrop?.type === 'group' && activeDrop.groupId === block.id
                }
                onEditSchema={handleOpenSchemaCreator}
              />
            ))}
          </Canvas>
          {miniMapOpen && (
            <MiniMap
              items={miniItems}
              containerWidth={width}
              containerHeight={height}
            />
          )}
        </div>
        <Inspector
          selected={selectedBlocks}
          selectedLink={selectedLink}
          onDeleteLink={handleDeleteLink}
          onUpdateLinkType={handleUpdateLinkType}
          onUpdateLinkLabel={handleUpdateLinkLabel}
          types={types}
          onUpdatePosition={handleUpdatePosition}
          onUnplace={handleUnplace}
          onDeleteGroup={handleDeleteGroup}
          onDeleteBlock={handleDeleteBlock}
          onDeleteBlocks={handleDeleteBlocks}
          onRenameGroup={handleRenameGroup}
          onUpdateObjectValues={handleUpdateObjectValues}
          onEditSchema={handleOpenSchemaCreator}
          membersByGroup={membersByGroup}
          onAlignSelected={handleAlignSelected}
          onDistributeSelected={handleDistributeSelected}
        />
      </div>
      <StatusBar
        viewport={viewport}
        placedCount={placements.length}
        blockCount={blocks.length}
        linksCount={links.length}
        message={notice}
        onZoomIn={() => zoomAtCenter(1.35)}
        onZoomOut={() => zoomAtCenter(1 / 1.35)}
        onReset={() => {
          setViewport(DEFAULT_VIEWPORT)
          setSelectedIds(new Set())
        }}
      />
      {schemaCreatorOpen && (<Suspense fallback={<span role="status">Loading…</span>}>
      <SchemaCreator
        isOpen={schemaCreatorOpen}
        schema={schemaToEdit}
        onClose={handleCloseSchemaCreator}
        onSave={handleSaveSchema}
      />
      </Suspense>)}
      {searchOpen && (<Suspense fallback={<span role="status">Loading…</span>}>
      <SearchOverlay
        open={searchOpen}
        blocks={blocks}
        types={types}
        unplacedBlockIds={unplacedBlockIds}
        onClose={() => setSearchOpen(false)}
        onSelect={focusBlock}
      />
      </Suspense>)}
      <ShareDialog
        boardId={canAdminister && sharingBoardId === boardId ? boardId : null}
        onClose={() => setSharingBoardId(null)}
        onChanged={() =>
          void queryClient.invalidateQueries({ queryKey: ['boards'] })
        }
      />
      </div>
    </BoardAccessProvider>
  )
}
