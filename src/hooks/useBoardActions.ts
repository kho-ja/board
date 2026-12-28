import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { Tool } from '#/components/canvas/tools'
import type { ObservableMembership } from '#/components/canvas/BlockShell'
import type { ObservableLink, FileBlockData, FileGroupBlockData, BlockData } from '#/types'
import { screenToWorld, type ViewportTransform } from '#/lib/canvas/transform'
import { useCallback } from 'react'
import type { Collections } from '#/collections'
import type { ObservableBlock, ObservablePlacement } from '#/components/canvas/BlockShell'
import type { TextBlockData, Vec } from '#/types'
import type { useUndoRedo } from './useUndoRedo'

export const BLOCK_WIDTH = 180
export const BLOCK_HEIGHT = 92
const GROUP_WIDTH = 280
const GROUP_HEIGHT = 220
const OBJECT_WIDTH = 240
const OBJECT_HEIGHT = 160

const DEFAULT_TEXT = 'Text'

export const sizeForBlock = (kind: string) => {
  if (kind === 'file-group') return { width: GROUP_WIDTH, height: GROUP_HEIGHT }
  if (kind === 'file' || kind === 'text') return { width: BLOCK_WIDTH, height: BLOCK_HEIGHT }
  return { width: OBJECT_WIDTH, height: OBJECT_HEIGHT }
}

export const updatePlacement = (
  collections: Collections,
  blockId: string,
  positionX: number,
  positionY: number,
) => {
  collections.placementsCollection.update(blockId, (draft) => {
    draft.positionX = positionX
    draft.positionY = positionY
  })
}

export const updateBlockData = (
  collections: Collections,
  blockId: string,
  data: BlockData,
) => {
  collections.blocksCollection.update(blockId, (draft) => {
    draft.data = data
  })
}

interface ActionOptions {
  blocks: ObservableBlock[]
  memberships: ObservableMembership[]
  links: ObservableLink[]
  selectedLinkId: string | null
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>
  setSelectedLinkId: Dispatch<SetStateAction<string | null>>
  setTool: Dispatch<SetStateAction<Tool>>
  viewCenter: () => Vec
  viewport: ViewportTransform
  containerRef: RefObject<HTMLDivElement | null>
  selectedIds: Set<string>
  placementMap: Map<string, ObservablePlacement>
  clearDrag: () => void
  collections: Collections
  runRecorded: ReturnType<typeof useUndoRedo>['runRecorded']
  byId: Map<string, ObservableBlock>
}

export function useBoardActions({
  selectedIds, placementMap, clearDrag, collections, runRecorded, byId,
  blocks, memberships, links, selectedLinkId, setSelectedIds,
  setSelectedLinkId, setTool, viewCenter, viewport, containerRef,
}: ActionOptions) {
  // M10 —Egroup drag commit: all selected placements move together in a
  // single batched undo/redo action. Members without a placement (selected
  // from the dock but never placed) are skipped.
  const handleDragEnd = useCallback((blockId: string, position: Vec) => {
    const group =
      selectedIds.has(blockId) && selectedIds.size > 1
        ? Array.from(selectedIds)
        : [blockId]
    clearDrag()
    const base = placementMap.get(blockId)
    if (!base) {
      const placement = {
        blockId,
        positionX: position.x,
        positionY: position.y,
      }
      runRecorded(
        'Place block',
        () => void collections.placementsCollection.insert(placement),
        () => void collections.placementsCollection.delete(blockId),
        () => void collections.placementsCollection.insert(placement),
      )
      return
    }

    const dx = position.x - base.positionX
    const dy = position.y - base.positionY
    if (dx === 0 && dy === 0) return

    const moves: {
      id: string
      prevX: number
      prevY: number
      nextX: number
      nextY: number
    }[] = []
    for (const id of group) {
      const p = placementMap.get(id)
      if (!p) continue
      moves.push({
        id,
        prevX: p.positionX,
        prevY: p.positionY,
        nextX: Math.round(p.positionX + dx),
        nextY: Math.round(p.positionY + dy),
      })
    }
    if (moves.length === 0) return
    if (moves.every((m) => m.prevX === m.nextX && m.prevY === m.nextY)) return

    const label = moves.length === 1 ? 'Move block' : `Move ${moves.length} blocks`
    const applyMoves = () => {
      for (const m of moves) {
        collections.placementsCollection.update(m.id, (draft) => {
          draft.positionX = m.nextX
          draft.positionY = m.nextY
        })
      }
    }
    runRecorded(
      label,
      applyMoves,
      () => {
        for (const m of moves) {
          collections.placementsCollection.update(m.id, (draft) => {
            draft.positionX = m.prevX
            draft.positionY = m.prevY
          })
        }
      },
      applyMoves,
    )
  }, [selectedIds, placementMap, clearDrag, collections, runRecorded])

  const commitText = useCallback((blockId: string, markdown: string) => {
    const block = byId.get(blockId)
    const prev = block?.data
    const applyText = () => {
      collections.blocksCollection.update(blockId, (draft) => {
        draft.data = { kind: 'text', markdown } satisfies TextBlockData
      })
    }
    runRecorded(
      'Edit text',
      applyText,
      () => {
        if (prev) {
          collections.blocksCollection.update(blockId, (draft) => {
            draft.data = prev
          })
        }
      },
      applyText,
    )
  }, [byId, collections, runRecorded])

  const addTextAt = useCallback(
    async (world: Vec, initialText = DEFAULT_TEXT) => {
      const id = crypto.randomUUID()
      const block = {
        id,
        kind: 'text',
        data: { kind: 'text', markdown: initialText } satisfies TextBlockData,
        schemaVersion: '1',
      }
      const placement = {
        blockId: id,
        positionX: Math.round(world.x - BLOCK_WIDTH / 2),
        positionY: Math.round(world.y - BLOCK_HEIGHT / 2),
      }
      const insertText = () => {
        const tx = collections.blocksCollection.insert(block)
        void tx.isPersisted.promise.then(() => {
          collections.placementsCollection.insert(placement)
        })
      }
      runRecorded(
        'Add text',
        insertText,
        () => {
          collections.placementsCollection.delete(id)
          collections.blocksCollection.delete(id)
        },
        insertText,
      )
      setSelectedIds(new Set([id]))
    },
    [collections, runRecorded, setSelectedIds],
  )

  const placeBlockAt = useCallback(
    (blockId: string, world: Vec) => {
      const existing = placementMap.get(blockId)
      if (existing) return
      const size = sizeForBlock(byId.get(blockId)?.kind ?? '')
      const placement = {
        blockId,
        positionX: Math.round(world.x - size.width / 2),
        positionY: Math.round(world.y - size.height / 2),
      }
      runRecorded(
        'Place block',
        () => void collections.placementsCollection.insert(placement),
        () => void collections.placementsCollection.delete(blockId),
        () => void collections.placementsCollection.insert(placement),
      )
      setSelectedIds(new Set([blockId]))
      setTool('move')
    },
    [byId, collections, placementMap, runRecorded, setSelectedIds, setTool],
  )

  const handlePlaceAsset = useCallback(
    (blockId: string) => {
      placeBlockAt(blockId, viewCenter())
    },
    [placeBlockAt, viewCenter],
  )

  const createGroup = useCallback(async () => {
    const id = crypto.randomUUID()
    const origin = viewCenter()
    const block = {
      id,
      kind: 'file-group',
      data: {
        kind: 'file-group',
        name: 'File Group',
        currentView: 'card',
      } satisfies FileGroupBlockData,
      schemaVersion: '1',
    }
    const placement: ObservablePlacement = {
      blockId: id,
      positionX: Math.round(origin.x - GROUP_WIDTH / 2),
      positionY: Math.round(origin.y - GROUP_HEIGHT / 2),
    }
    runRecorded(
      'Create group',
      () => {
        const tx = collections.blocksCollection.insert(block)
        void tx.isPersisted.promise.then(() => {
          collections.placementsCollection.insert(placement)
        })
      },
      () => {
        collections.placementsCollection.delete(id)
        collections.blocksCollection.delete(id)
      },
      () => {
        const tx = collections.blocksCollection.insert(block)
        void tx.isPersisted.promise.then(() => {
          collections.placementsCollection.insert(placement)
        })
      },
    )
    setTool('move')
    setSelectedIds(new Set([id]))
  }, [collections, viewCenter, runRecorded, setSelectedIds, setTool])

  const handleDropBlockOnGroup = useCallback(
    (groupId: string, blockId: string, client: Vec) => {
      // Clear the preview even if the destination disappeared during the drag.
      clearDrag()
      const block = byId.get(blockId)
      if (!block || block.kind !== 'file') return
      const group = byId.get(groupId)
      if (!group || group.kind !== 'file-group') return

      const existingPlacement = placementMap.get(blockId)
      const existingMembership = memberships.find(
        (m) => m.groupId === groupId && m.memberId === blockId,
      )
      const membership: ObservableMembership = {
        id: crypto.randomUUID(),
        groupId,
        memberId: blockId,
      }

      const rect = containerRef.current?.getBoundingClientRect()
      const world =
        rect && rect.width > 0 && rect.height > 0
          ? screenToWorld(viewport, { x: client.x - rect.left, y: client.y - rect.top })
          : viewCenter()

      runRecorded(
        'Add to group',
        () => {
          if (!existingMembership) {
            collections.membershipsCollection.insert(membership)
          }
          if (!existingPlacement) {
            const size = sizeForBlock(block.kind)
            collections.placementsCollection.insert({
              blockId,
              positionX: Math.round(world.x - size.width / 2),
              positionY: Math.round(world.y - size.height / 2),
            })
          }
        },
        () => {
          if (!existingMembership) {
            collections.membershipsCollection.delete(membership.id)
          }
          if (!existingPlacement) {
            collections.placementsCollection.delete(blockId)
          }
        },
        () => {
          if (!existingMembership) {
            collections.membershipsCollection.insert(membership)
          }
          if (!existingPlacement) {
            const size = sizeForBlock(block.kind)
            collections.placementsCollection.insert({
              blockId,
              positionX: Math.round(world.x - size.width / 2),
              positionY: Math.round(world.y - size.height / 2),
            })
          }
        },
      )
    },
    [byId, clearDrag, collections, containerRef, memberships, placementMap, runRecorded, viewCenter, viewport],
  )

  const handleRemoveFromGroup = useCallback(
    (groupId: string, memberId: string, world: Vec) => {
      const membership = memberships.find(
        (m) => m.groupId === groupId && m.memberId === memberId,
      )
      if (!membership) return
      const block = byId.get(memberId)
      const existing = placementMap.get(memberId)
      const size = block ? sizeForBlock(block.kind) : { width: 220, height: 80 }
      const newPlacement: ObservablePlacement = {
        blockId: memberId,
        positionX: Math.round(world.x - size.width / 2),
        positionY: Math.round(world.y - size.height / 2),
      }

      runRecorded(
        'Extract from group',
        () => {
          collections.membershipsCollection.delete(membership.id)
          if (existing) {
            updatePlacement(collections, memberId, newPlacement.positionX, newPlacement.positionY)
          } else {
            collections.placementsCollection.insert(newPlacement)
          }
        },
        () => {
          collections.membershipsCollection.insert(membership)
          if (existing) {
            updatePlacement(collections, memberId, existing.positionX, existing.positionY)
          } else {
            collections.placementsCollection.delete(memberId)
          }
        },
        () => {
          collections.membershipsCollection.delete(membership.id)
          if (existing) {
            updatePlacement(collections, memberId, newPlacement.positionX, newPlacement.positionY)
          } else {
            collections.placementsCollection.insert(newPlacement)
          }
        },
      )
      setSelectedIds(new Set([memberId]))
    },
    [byId, collections, memberships, placementMap, runRecorded, setSelectedIds],
  )

  const handleGroupViewChange = useCallback(
    (blockId: string, view: 'card' | 'list') => {
      const block = blocks.find((b) => b.id === blockId)
      if (!block) return
      const prevData = block.data
      const nextData: FileGroupBlockData = {
        kind: 'file-group',
        name: (prevData as FileGroupBlockData).name,
        currentView: view,
      }
      runRecorded(
        'Change view',
        () => void updateBlockData(collections, blockId, nextData),
        () => void updateBlockData(collections, blockId, prevData as FileGroupBlockData),
        () => void updateBlockData(collections, blockId, nextData),
      )
    },
    [blocks, collections, runRecorded],
  )

  // M17 —Eper-block render view (right-click menu): only the view field
  // changes; everything else about the file stays untouched.
  const handleBlockViewChange = useCallback(
    (blockId: string, view: string) => {
      const block = blocks.find((b) => b.id === blockId)
      if (!block || block.kind !== 'file') return
      const prevData = block.data as FileBlockData
      const nextData: FileBlockData = { ...prevData, view: view as FileBlockData['view'] }
      runRecorded(
        'Change view',
        () => void updateBlockData(collections, blockId, nextData),
        () => void updateBlockData(collections, blockId, prevData),
        () => void updateBlockData(collections, blockId, nextData),
      )
    },
    [blocks, collections, runRecorded],
  )

  const handleRenameGroup = useCallback(
    (blockId: string, name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const block = blocks.find((b) => b.id === blockId)
      if (!block) return
      const prevData = block.data
      const prev = prevData as FileGroupBlockData
      const nextData: FileGroupBlockData = {
        kind: 'file-group',
        name: trimmed,
        currentView: prev.currentView,
      }
      runRecorded(
        'Rename group',
        () => void updateBlockData(collections, blockId, nextData),
        () => void updateBlockData(collections, blockId, prevData as FileGroupBlockData),
        () => void updateBlockData(collections, blockId, nextData),
      )
    },
    [blocks, collections, runRecorded],
  )

  const handleUnplaceBlocks = useCallback(
    (blockIds: Iterable<string>) => {
      const ids = Array.from(blockIds)
      const toUnplace: ObservablePlacement[] = []
      for (const id of ids) {
        const existing = placementMap.get(id)
        if (existing) {
          toUnplace.push({
            blockId: existing.blockId,
            positionX: existing.positionX,
            positionY: existing.positionY,
          })
        }
      }
      if (toUnplace.length === 0) return
      const label =
        toUnplace.length === 1 ? 'Remove from board' : `Remove ${toUnplace.length} blocks`
      runRecorded(
        label,
        () => {
          for (const p of toUnplace) {
            collections.placementsCollection.delete(p.blockId)
          }
        },
        () => {
          for (const p of toUnplace) {
            collections.placementsCollection.insert(p)
          }
        },
        () => {
          for (const p of toUnplace) {
            collections.placementsCollection.delete(p.blockId)
          }
        },
      )
      setSelectedIds((prev) => {
        const next = new Set(prev)
        for (const p of toUnplace) next.delete(p.blockId)
        return next
      })
    },
    [collections, placementMap, runRecorded, setSelectedIds],
  )

  const handleDuplicate = useCallback(
    (sourceId: string) => {
      const source = byId.get(sourceId)
      const origin = placementMap.get(sourceId)
      if (!source || !origin) return

      const id = crypto.randomUUID()
      const copy = {
        id, kind: source.kind, schemaVersion: source.schemaVersion,
        data: structuredClone(source.data),
      }
      const placement = {
        blockId: id, positionX: origin.positionX + 32, positionY: origin.positionY + 32,
      }
      const members = memberships
        .filter((m) => m.groupId === sourceId)
        .map(({ memberId }) => ({ id: crypto.randomUUID(), groupId: id, memberId }))
      let generation = 0
      const insert = () => {
        const attempt = ++generation
        const tx = collections.blocksCollection.insert(copy)
        void tx.isPersisted.promise.then(() => {
          if (attempt !== generation) return
          if (members.length) collections.membershipsCollection.insert(members)
          collections.placementsCollection.insert(placement)
        })
      }
      runRecorded('Duplicate block', insert, () => {
        generation++
        for (const m of members) {
          if (collections.membershipsCollection.has(m.id)) collections.membershipsCollection.delete(m.id)
        }
        if (collections.placementsCollection.has(id)) collections.placementsCollection.delete(id)
        collections.blocksCollection.delete(id)
      }, insert)
      setSelectedLinkId(null)
      setSelectedIds(new Set([id]))
    },
    [byId, collections, memberships, placementMap, runRecorded, setSelectedIds, setSelectedLinkId],
  )

  const handleUnplace = useCallback(
    (blockId: string) => {
      handleUnplaceBlocks([blockId])
    },
    [handleUnplaceBlocks],
  )

  const handleDeleteGroup = useCallback(
    (groupId: string) => {
      const groupMemberships = memberships.filter((m) => m.groupId === groupId)
      const groupPlacement = placementMap.get(groupId)
      runRecorded(
        'Delete group',
        () => {
          for (const m of groupMemberships) {
            collections.membershipsCollection.delete(m.id)
          }
          collections.placementsCollection.delete(groupId)
        },
        () => {
          if (groupPlacement) {
            collections.placementsCollection.insert(groupPlacement)
          }
          for (const m of groupMemberships) {
            collections.membershipsCollection.insert(m)
          }
        },
        () => {
          for (const m of groupMemberships) {
            collections.membershipsCollection.delete(m.id)
          }
          collections.placementsCollection.delete(groupId)
        },
      )
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(groupId)
        return next
      })
    },
    [collections, memberships, placementMap, runRecorded, setSelectedIds],
  )

  const handleDeleteBlocks = useCallback(
    (blockIds: Iterable<string>) => {
      const ids = Array.from(blockIds)
      const toDeleteBlocks: ObservableBlock[] = []
      const toDeletePlacements: ObservablePlacement[] = []
      const toDeleteMemberships: ObservableMembership[] = []
      const toDeleteLinks: ObservableLink[] = []

      for (const id of ids) {
        const block = byId.get(id)
        if (block) toDeleteBlocks.push(block)

        const placement = placementMap.get(id)
        if (placement) toDeletePlacements.push(placement)

        for (const m of memberships) {
          if (m.memberId === id || m.groupId === id) {
            if (!toDeleteMemberships.some((existing) => existing.id === m.id)) {
              toDeleteMemberships.push(m)
            }
          }
        }

        for (const l of links) {
          if (l.blockAId === id || l.blockBId === id) {
            if (!toDeleteLinks.some((existing) => existing.id === l.id)) {
              toDeleteLinks.push(l)
            }
          }
        }
      }

      if (toDeleteBlocks.length === 0) return

      const label =
        toDeleteBlocks.length === 1
          ? `Delete ${toDeleteBlocks[0].kind}`
          : `Delete ${toDeleteBlocks.length} assets`

      runRecorded(
        label,
        () => {
          for (const l of toDeleteLinks) {
            collections.linksCollection.delete(l.id)
          }
          for (const m of toDeleteMemberships) {
            collections.membershipsCollection.delete(m.id)
          }
          for (const p of toDeletePlacements) {
            collections.placementsCollection.delete(p.blockId)
          }
          for (const b of toDeleteBlocks) {
            collections.blocksCollection.delete(b.id)
          }
        },
        () => {
          for (const b of toDeleteBlocks) {
            collections.blocksCollection.insert(b)
          }
          for (const p of toDeletePlacements) {
            collections.placementsCollection.insert(p)
          }
          for (const m of toDeleteMemberships) {
            collections.membershipsCollection.insert(m)
          }
          for (const l of toDeleteLinks) {
            collections.linksCollection.insert(l)
          }
        },
        () => {
          for (const l of toDeleteLinks) {
            collections.linksCollection.delete(l.id)
          }
          for (const m of toDeleteMemberships) {
            collections.membershipsCollection.delete(m.id)
          }
          for (const p of toDeletePlacements) {
            collections.placementsCollection.delete(p.blockId)
          }
          for (const b of toDeleteBlocks) {
            collections.blocksCollection.delete(b.id)
          }
        },
      )

      setSelectedIds((prev) => {
        const next = new Set(prev)
        for (const b of toDeleteBlocks) next.delete(b.id)
        return next
      })
      if (selectedLinkId && toDeleteLinks.some((l) => l.id === selectedLinkId)) {
        setSelectedLinkId(null)
      }
    },
    [byId, collections, links, memberships, placementMap, runRecorded, selectedLinkId, setSelectedIds, setSelectedLinkId],
  )

  const handleDeleteBlock = useCallback(
    (blockId: string) => {
      handleDeleteBlocks([blockId])
    },
    [handleDeleteBlocks],
  )

  return {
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
  }
}
