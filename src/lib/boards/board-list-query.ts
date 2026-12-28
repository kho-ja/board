import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { listBoardsFn } from './boards.functions'

const freshness = 15_000

export const boardListQuery = queryOptions({
  queryKey: ['boards'],
  queryFn: () => listBoardsFn(),
  staleTime: freshness,
})

export function loadBoardList(client: QueryClient) {
  // ensureQueryData alone also returns stale or explicitly invalidated data.
  const state = client.getQueryState(boardListQuery.queryKey)
  if (state && (state.isInvalidated || Date.now() - state.dataUpdatedAt >= freshness)) {
    return client.fetchQuery(boardListQuery)
  }
  return client.ensureQueryData(boardListQuery)
}
