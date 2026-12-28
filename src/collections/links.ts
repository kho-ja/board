import { createCollection } from '@tanstack/react-db'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import type { QueryClient } from '@tanstack/react-query'

import type { z } from 'zod'
import { batchHandlers, type Writes } from './batch-writer'
import { listLinksFn, mutateLinksFn } from '#/db/queries.functions'
import { LinkSchema } from '#/types/schemas'

export function createLinksCollection(
  queryClient: QueryClient,
  boardId: string,
) {
  type Row = z.output<typeof LinkSchema>
  const collection = createCollection(
    queryCollectionOptions({
      id: `links:${boardId}`,
      queryKey: ['links', boardId],
      queryClient,
      schema: LinkSchema,
      getKey: (link) => link.id,
      queryFn: async () => listLinksFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        mutations => mutateLinksFn({ data: { boardId, mutations } }),
        row => row.id,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
