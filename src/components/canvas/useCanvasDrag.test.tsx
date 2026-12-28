import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useCanvasDrag } from './useCanvasDrag'

it('moves peers and link endpoints without rendering the board or changing saved positions', () => {
  const peer = document.createElement('div')
  const elements = { current: new Map([['b', peer]]) }
  const placements = new Map(['a', 'b'].map((blockId, index) => [
    blockId, { blockId, positionX: index * 100, positionY: 10 },
  ]))
  const selection = new Set(['a', 'b', 'unplaced'])
  const render = vi.fn(() => useCanvasDrag(elements, placements, selection))
  const { result } = renderHook(render)
  const { drag, handleDragMove, clearDrag } = result.current
  const listener = vi.fn()
  const unsubscribe = drag.subscribe(listener)
  handleDragMove('a', { x: 15, y: 8 })
  expect(peer.style.translate).toBe('15px -2px')
  expect(drag.read().get('b')).toEqual({ x: 115, y: 8 })
  expect(drag.read().size).toBe(2)
  expect(placements.get('b')?.positionX).toBe(100)
  selection.delete('b')
  handleDragMove('a', { x: 20, y: 10 })
  expect(peer.style.translate).toBe('')
  expect(drag.read().has('b')).toBe(false)
  clearDrag()
  expect(peer.style.translate).toBe('')
  expect(drag.read().size).toBe(0)
  expect(listener).toHaveBeenCalledTimes(3)
  expect(render).toHaveBeenCalledTimes(1)
  unsubscribe()
})
