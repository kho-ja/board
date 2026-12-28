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
  const collection = createCollection(
    queryCollectionOptions({
      id: `types:${boardId}`,
      queryKey: ['types', boardId],
      queryClient,
      schema: TypeSchema,
      getKey: (type) => type.id,
      queryFn: async () => listTypesFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        mutations => mutateTypesFn({ data: { boardId, mutations } }),
        row => row.id,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
