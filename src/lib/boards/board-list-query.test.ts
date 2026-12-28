import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { boardListQuery, loadBoardList } from './board-list-query'
import { listBoardsFn } from './boards.functions'

vi.mock('./boards.functions', () => ({ listBoardsFn: vi.fn(async () => []) }))

it('shares loader data with mounted observers and respects explicit invalidation', async () => {
  const client = new QueryClient()
  try {
    await loadBoardList(client)
    const unsubscribe = new QueryObserver(client, boardListQuery).subscribe(() => {})
    await loadBoardList(client)
    unsubscribe()
    expect(listBoardsFn).toHaveBeenCalledTimes(1)
    await client.invalidateQueries({ queryKey: ['boards'] })
    await loadBoardList(client)
    expect(listBoardsFn).toHaveBeenCalledTimes(2)
  } finally {
    client.clear()
  }
})

it('refreshes a fresh list missing the requested board only once', async () => {
  const client = new QueryClient()
  try {
    vi.mocked(listBoardsFn).mockClear()
    client.setQueryData(boardListQuery.queryKey, [])
    await loadBoardList(client, 'new-share')
    expect(listBoardsFn).toHaveBeenCalledTimes(1)
    client.clear()
    await loadBoardList(client, 'missing')
    expect(listBoardsFn).toHaveBeenCalledTimes(2)
  } finally {
    client.clear()
  }
})
