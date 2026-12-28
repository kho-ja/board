import { useCallback, useEffect, useRef, useState } from 'react'

export function useBlockMeasurements(byId: ReadonlyMap<string, unknown>) {
  const elements = useRef(new Map<string, HTMLDivElement>())
  const observer = useRef<ResizeObserver | null>(null)
  const [measuredSizes, setSizes] = useState(new Map<string, { width: number; height: number }>())
  const register = useCallback((id: string, node: HTMLDivElement | null) => {
    const previous = elements.current.get(id)
    if (previous) observer.current?.unobserve(previous)
    if (!node) {
      // Retain the last world size for culled blocks.
      elements.current.delete(id)
      return
    }
    elements.current.set(id, node)
    observer.current?.observe(node, { box: 'border-box' })
  }, [])

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(entries => {
      const changes = entries.flatMap(entry => {
        const id = (entry.target as HTMLElement).dataset.blockId
        const box = entry.borderBoxSize?.[0]
        if (!id || !box || !box.inlineSize || !box.blockSize) return []
        return [{ id, width: box.inlineSize, height: box.blockSize }]
      })
      setSizes(prev => {
        let next = prev
        for (const { id, width, height } of changes) {
          const old = prev.get(id)
          if (old?.width === width && old.height === height) continue
          if (next === prev) next = new Map(prev)
          next.set(id, { width, height })
        }
        return next
      })
    })
    observer.current = ro
    elements.current.forEach(node => ro.observe(node, { box: 'border-box' }))
    return () => {
      observer.current = null
      ro.disconnect()
    }
  }, [])
  // Prune measured sizes for deleted blocks so the cache doesn't grow.
  useEffect(() => {
    setSizes((prev) => {
      if (prev.size === 0) return prev
      let changed = false
      const next = new Map(prev)
      for (const id of prev.keys()) {
        if (!byId.has(id)) {
          next.delete(id)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [byId])

  return { elements, register, measuredSizes }
}
