import { tabId } from '#/lib/collaboration/protocol'
import { createCollection } from '@tanstack/react-db'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import type { QueryClient } from '@tanstack/react-query'

import type { z } from 'zod'
import { batchHandlers, type Writes } from './batch-writer'
import { listBlocksFn, mutateBlocksFn } from '#/db/queries.functions'
import { BlockSchema } from '#/types/schemas'

export function createBlocksCollection(
  queryClient: QueryClient,
  boardId: string,
) {
  type Row = z.output<typeof BlockSchema>
  const getKey = (row: Row) => row.id
  const collection = createCollection(
    queryCollectionOptions({
      id: `blocks:${boardId}`,
      queryKey: ['blocks', boardId],
      queryClient,
      schema: BlockSchema,
      getKey,
      queryFn: async () => listBlocksFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        boardId, 'blocks',
        mutations => mutateBlocksFn({ data: { boardId, mutations, source: tabId } }),
        getKey,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
