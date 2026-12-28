import { createCollection } from '@tanstack/react-db'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import type { QueryClient } from '@tanstack/react-query'

import type { z } from 'zod'
import { batchHandlers, type Writes } from './batch-writer'
import { listMembershipsFn, mutateMembershipsFn } from '#/db/queries.functions'
import { MembershipSchema } from '#/types/schemas'

export function createMembershipsCollection(
  queryClient: QueryClient,
  boardId: string,
) {
  type Row = z.output<typeof MembershipSchema>
  const collection = createCollection(
    queryCollectionOptions({
      id: `memberships:${boardId}`,
      queryKey: ['memberships', boardId],
      queryClient,
      schema: MembershipSchema,
      getKey: (membership) => membership.id,
      queryFn: async () => listMembershipsFn({ data: { boardId } }),
      ...batchHandlers<Row>(
        mutations => mutateMembershipsFn({ data: { boardId, mutations } }),
        row => row.id,
        (): Writes<Row> => collection.utils,
      ),
    }),
  )
  return collection
}
