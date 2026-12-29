import { tabId } from '#/lib/collaboration/protocol'
import { createCollection } from '@tanstack/react-db'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import type { QueryClient } from '@tanstack/react-query'

import type { z } from 'zod'
import { batchHandlers, type Writes } from './batch-writer'
import { listViewsFn, mutateViewsFn } from '#/db/queries.functions'
import { ViewSchema } from '#/types/schemas'

export function createViewsCollection(
  queryClient: QueryClient,
  boardId: string,
) {
  type Row = z.output<typeof ViewSchema>
  const getKey = (row: Row) => row.id
  const collection = createCollection(
    queryCollectionOptions({
      id: `views:${boardId}`,
      queryKey: ['views', boardId],
      queryClient,
      schema: ViewSchema,
      getKey,
      queryFn: async () => listViewsFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        boardId, 'views',
        mutations => mutateViewsFn({ data: { boardId, mutations, source: tabId } }),
        getKey,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
