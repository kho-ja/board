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
  const collection = createCollection(
    queryCollectionOptions({
      id: `views:${boardId}`,
      queryKey: ['views', boardId],
      queryClient,
      schema: ViewSchema,
      getKey: (view) => view.id,
      queryFn: async () => listViewsFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        mutations => mutateViewsFn({ data: { boardId, mutations } }),
        row => row.id,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
