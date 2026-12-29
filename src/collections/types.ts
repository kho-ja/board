import { tabId } from '#/lib/collaboration/protocol'
import { createCollection } from '@tanstack/react-db'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import type { QueryClient } from '@tanstack/react-query'

import type { z } from 'zod'
import { batchHandlers, type Writes } from './batch-writer'
import { listTypesFn, mutateTypesFn } from '#/db/queries.functions'
import { TypeSchema } from '#/types/schemas'

export function createTypesCollection(
  queryClient: QueryClient,
  boardId: string,
) {
  type Row = z.output<typeof TypeSchema>
  const getKey = (row: Row) => row.id
  const collection = createCollection(
    queryCollectionOptions({
      id: `types:${boardId}`,
      queryKey: ['types', boardId],
      queryClient,
      schema: TypeSchema,
      getKey,
      queryFn: async () => listTypesFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        boardId, 'types',
        mutations => mutateTypesFn({ data: { boardId, mutations, source: tabId } }),
        getKey,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
