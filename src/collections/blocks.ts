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
  const collection = createCollection(
    queryCollectionOptions({
      id: `blocks:${boardId}`,
      queryKey: ['blocks', boardId],
      queryClient,
      schema: BlockSchema,
      getKey: (block) => block.id,
      queryFn: async () => listBlocksFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        mutations => mutateBlocksFn({ data: { boardId, mutations } }),
        row => row.id,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
