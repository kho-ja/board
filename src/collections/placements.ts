import { tabId } from '#/lib/collaboration/protocol'
import { createCollection } from '@tanstack/react-db'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import type { QueryClient } from '@tanstack/react-query'

import type { z } from 'zod'
import { batchHandlers, type Writes } from './batch-writer'
import { listPlacementsFn, mutatePlacementsFn } from '#/db/queries.functions'
import { PlacementSchema } from '#/types/schemas'

export function createPlacementsCollection(
  queryClient: QueryClient,
  boardId: string,
) {
  type Row = z.output<typeof PlacementSchema>
  const getKey = (row: Row) => row.blockId
  const collection = createCollection(
    queryCollectionOptions({
      id: `placements:${boardId}`,
      queryKey: ['placements', boardId],
      queryClient,
      schema: PlacementSchema,
      getKey,
      queryFn: async () => listPlacementsFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        boardId, 'placements',
        mutations => mutatePlacementsFn({ data: { boardId, mutations, source: tabId } }),
        getKey,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
