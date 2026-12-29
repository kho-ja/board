import { tabId } from '#/lib/collaboration/protocol'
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
  const getKey = (row: Row) => row.id
  const collection = createCollection(
    queryCollectionOptions({
      id: `links:${boardId}`,
      queryKey: ['links', boardId],
      queryClient,
      schema: LinkSchema,
      getKey,
      queryFn: async () => listLinksFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        boardId, 'links',
        mutations => mutateLinksFn({ data: { boardId, mutations, source: tabId } }),
        getKey,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
