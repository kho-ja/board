import { useCallback, useState, useSyncExternalStore } from 'react'
import type { ComponentProps, RefObject } from 'react'
import type { Vec } from '#/types'
import type { ObservablePlacement } from './BlockShell'
import { LinksLayer } from './LinksLayer'

function createDragStore() {
  let positions = new Map<string, Vec>()
  const listeners = new Set<() => void>()
  return {
    read: () => positions,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    publish(next: Map<string, Vec>) {
      positions = next
      listeners.forEach(listener => listener())
    },
  }
}

export function useCanvasDrag(
  elements: RefObject<Map<string, HTMLDivElement>>,
  placements: Map<string, ObservablePlacement>,
  selected: Set<string>,
) {
  const [drag] = useState(createDragStore)
  const clearDrag = useCallback(() => {
    for (const id of drag.read().keys()) {
      const node = elements.current.get(id)
      if (node) node.style.translate = ''
    }
    drag.publish(new Map())
  }, [drag, elements])

  // BlockShell schedules this once per frame and positions the pointer owner.
  const handleDragMove = useCallback((id: string, pos: Vec) => {
    const next = new Map([[id, pos]])
    const base = placements.get(id)
    if (base && selected.has(id)) {
      const dx = pos.x - base.positionX
      const dy = pos.y - base.positionY
      for (const peer of selected) {
        const row = placements.get(peer)
        if (!row || peer === id) continue
        next.set(peer, { x: row.positionX + dx, y: row.positionY + dy })
        const node = elements.current.get(peer)
        if (node) node.style.translate = dx + 'px ' + dy + 'px'
      }
    }
    // Selection can change mid-drag, for example when Escape clears it.
    for (const previous of drag.read().keys()) {
      if (next.has(previous)) continue
      const node = elements.current.get(previous)
      if (node) node.style.translate = ''
    }
    drag.publish(next)
  }, [drag, elements, placements, selected])
  return { drag, handleDragMove, clearDrag }
}

export function LiveLinks({ drag, getBlockRect, ...props }: ComponentProps<typeof LinksLayer> & {
  drag: ReturnType<typeof createDragStore>
}) {
  const positions = useSyncExternalStore(drag.subscribe, drag.read, drag.read)
  return <LinksLayer {...props} getBlockRect={id => {
    const rect = getBlockRect(id)
    const pos = positions.get(id)
    return rect && pos ? { ...rect, ...pos } : rect
  }} />
}
