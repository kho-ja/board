import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { listBoardsFn } from './boards.functions'

export const boardListQuery = queryOptions({
  queryKey: ['boards'],
  queryFn: () => listBoardsFn(),
  staleTime: 15_000,
})

export function loadBoardList(client: QueryClient, requestedId?: string) {
  const cached = client.getQueryData(boardListQuery.queryKey)
  if (!cached) return client.ensureQueryData(boardListQuery)

  // A newly shared board can be missing even while the list is fresh.
  if (requestedId && !cached.some(board => board.id === requestedId)) {
    return client.fetchQuery({ ...boardListQuery, staleTime: 0 })
  }
  return client.fetchQuery(boardListQuery)
}
