import { z } from 'zod'
import {
  BlockSchema, PlacementSchema, MembershipSchema, TypeSchema, ViewSchema, LinkSchema,
} from '#/types/schemas'

const id = z.string().min(1)
export const BoardInput = z.object({ boardId: id })

function batch<I extends z.ZodType, U extends z.ZodType>(row: I, patch: U) {
  return BoardInput.extend({
    source: z.string().uuid().optional(),
    mutations: z.array(z.discriminatedUnion('op', [
      z.object({ op: z.literal('insert'), row }),
      z.object({ op: z.literal('update'), id, changes: patch.refine(
        value => !!value && Object.values(value).some(v => v !== undefined),
        'At least one change is required.',
      ) }),
      z.object({ op: z.literal('delete'), id }),
    ])).min(1),
  })
}

export const BlockBatch = batch(BlockSchema, z.object({
  data: BlockSchema.shape.data.optional(),
  schemaVersion: z.string().optional(),
}).strict())
export const PlacementBatch = batch(PlacementSchema, PlacementSchema.omit({ blockId: true }).partial().strict())
export const MembershipBatch = batch(MembershipSchema, MembershipSchema.omit({ id: true, createdAt: true }).partial().strict())
export const TypeBatch = batch(TypeSchema, TypeSchema.omit({ id: true, createdAt: true, updatedAt: true }).partial().strict())
export const ViewBatch = batch(ViewSchema, ViewSchema.omit({ id: true, createdAt: true, updatedAt: true }).partial().strict())
export const LinkBatch = batch(LinkSchema, LinkSchema.omit({ id: true, createdAt: true }).partial().strict())

export type Mutation<I, U> =
  | { op: 'insert'; row: I }
  | { op: 'update'; id: string; changes: U }
  | { op: 'delete'; id: string }
