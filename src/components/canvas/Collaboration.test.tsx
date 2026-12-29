import { render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { createPlacementsCollection } from '#/collections/placements'
import { listPlacementsFn } from '#/db/queries.functions'
import { tabId, type Notice } from '#/lib/collaboration/protocol'
import { Collaboration } from './Collaboration'

vi.mock('#/db/queries.functions', () => ({ listPlacementsFn: vi.fn(), mutatePlacementsFn: vi.fn() }))

it('refreshes a remote placement through the actual query collection and ignores sender echoes', async () => {
  let dispatch!: (message: Notice) => void
  const close = vi.fn()
  vi.stubGlobal('EventSource', class {
    close = close
    onmessage?: (event: { data: string }) => void
    constructor() {
      dispatch = notice => this.onmessage?.({ data: JSON.stringify(notice) })
    }
  })
  const client = new QueryClient()
  const collection = createPlacementsCollection(client, 'board')
  const list = vi.mocked(listPlacementsFn)
  const row = { boardId: 'board', blockId: 'block', positionX: 1, positionY: 0 }
  list.mockResolvedValue([row])
  await collection.preload()
  const ui = render(<QueryClientProvider client={client}>
    <Collaboration board="board" container={{ current: document.createElement('div') }}
      viewport={{ scale: 1, offset: { x: 0, y: 0 } }} drag={{ read: () => new Map() }}
      selected={new Set()} getRect={() => null} />
  </QueryClientProvider>)
  try {
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    dispatch({ kind: 'changed', table: 'blocks', source: tabId })
    list.mockResolvedValue([{ ...row, positionX: 50 }])
    dispatch({ kind: 'changed', table: 'placements', source: 'other' })
    dispatch({ kind: 'changed', table: 'placements', source: 'other' })
    await waitFor(() => expect(collection.get('block')?.positionX).toBe(50))
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
  } finally {
    ui.unmount()
    await collection.cleanup()
    client.clear()
    vi.unstubAllGlobals()
  }
  expect(close).toHaveBeenCalledOnce()
})
