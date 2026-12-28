import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useDraftLink } from './useDraftLink'

it('cancels a connection when its source disappears and keeps it cancelled on undo', () => {
  const placed = new Map([['source', true], ['other', true]])
  const { result, rerender } = renderHook(useDraftLink, { initialProps: placed })
  const draft = { fromBlockId: 'source', currentPos: { x: 10, y: 20 } }
  act(() => result.current[1](draft))
  rerender(new Map([['source', true]]))
  expect(result.current[0]).toEqual(draft)
  rerender(new Map())
  expect(result.current[0]).toBeNull()
  rerender(placed)
  expect(result.current[0]).toBeNull()
})
