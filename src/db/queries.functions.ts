import { changed } from '#/lib/collaboration/rooms.server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { applyBatch } from './batch.server'
import { BoardInput, BlockBatch, PlacementBatch, MembershipBatch, TypeBatch, ViewBatch, LinkBatch } from './batch'
import { encryptApiKey } from '#/lib/ai/encryption'
import { requireBoardRead, requireBoardWrite, requireUser } from '#/lib/auth/guards.server'

import {
  deleteApiKey,
  deleteBlock,
  deleteLink,
  deleteMembership,
  deletePlacement,
  deleteType,
  deleteView,
  insertBlock,
  insertLink,
  insertMembership,
  insertPlacement,
  insertType,
  insertView,
  listBlocks,
  listLinks,
  listMemberships,
  listPlacements,
  listTypes,
  listViews,
  updateBlock,
  updateLink,
  updateMembership,
  updatePlacement,
  updateType,
  updateView,
  upsertApiKey,
} from './queries.server'

/*
 * Every board-scoped server function re-checks the caller's membership of the
 * board it is about to touch. The board id comes from the client, so it is
 * treated as untrusted input: `requireBoardRead` / `requireBoardWrite` are what
 * actually decide whether a request may proceed.
 */

export const listBlocksFn = createServerFn({ method: 'GET' })
  .validator(BoardInput)
  .handler(async ({ data }) => {
    await requireBoardRead(data.boardId)
    return listBlocks(data.boardId)
  })

export const mutateBlocksFn = createServerFn({ method: 'POST' })
  .validator(BlockBatch)
  .handler(async ({ data }) => {
    await requireBoardWrite(data.boardId)
    const rows = await applyBatch(data.boardId, data.mutations, insertBlock, updateBlock, deleteBlock)
    changed(data.boardId, 'blocks', data.source)
    // PostgreSQL cascades a deleted block to these board-scoped tables.
    if (data.mutations.some(m => m.op === 'delete')) {
      changed(data.boardId, 'placements', data.source)
      changed(data.boardId, 'memberships', data.source)
      changed(data.boardId, 'links', data.source)
    }
    return rows
  })

export const listPlacementsFn = createServerFn({ method: 'GET' })
  .validator(BoardInput)
  .handler(async ({ data }) => {
    await requireBoardRead(data.boardId)
    return listPlacements(data.boardId)
  })

export const mutatePlacementsFn = createServerFn({ method: 'POST' })
  .validator(PlacementBatch)
  .handler(async ({ data }) => {
    await requireBoardWrite(data.boardId)
    const rows = await applyBatch(data.boardId, data.mutations, insertPlacement, updatePlacement, deletePlacement)
    changed(data.boardId, 'placements', data.source)
    return rows
  })

export const listMembershipsFn = createServerFn({ method: 'GET' })
  .validator(BoardInput)
  .handler(async ({ data }) => {
    await requireBoardRead(data.boardId)
    return listMemberships(data.boardId)
  })

export const mutateMembershipsFn = createServerFn({ method: 'POST' })
  .validator(MembershipBatch)
  .handler(async ({ data }) => {
    await requireBoardWrite(data.boardId)
    const rows = await applyBatch(data.boardId, data.mutations, insertMembership, updateMembership, deleteMembership)
    changed(data.boardId, 'memberships', data.source)
    return rows
  })

export const listTypesFn = createServerFn({ method: 'GET' })
  .validator(BoardInput)
  .handler(async ({ data }) => {
    await requireBoardRead(data.boardId)
    return listTypes(data.boardId)
  })

export const mutateTypesFn = createServerFn({ method: 'POST' })
  .validator(TypeBatch)
  .handler(async ({ data }) => {
    await requireBoardWrite(data.boardId)
    const rows = await applyBatch(data.boardId, data.mutations, insertType, updateType, deleteType)
    changed(data.boardId, 'types', data.source)
    return rows
  })

export const listViewsFn = createServerFn({ method: 'GET' })
  .validator(BoardInput)
  .handler(async ({ data }) => {
    await requireBoardRead(data.boardId)
    return listViews(data.boardId)
  })

export const mutateViewsFn = createServerFn({ method: 'POST' })
  .validator(ViewBatch)
  .handler(async ({ data }) => {
    await requireBoardWrite(data.boardId)
    const rows = await applyBatch(data.boardId, data.mutations, insertView, updateView, deleteView)
    changed(data.boardId, 'views', data.source)
    return rows
  })

export const listLinksFn = createServerFn({ method: 'GET' })
  .validator(BoardInput)
  .handler(async ({ data }) => {
    await requireBoardRead(data.boardId)
    return listLinks(data.boardId)
  })

export const mutateLinksFn = createServerFn({ method: 'POST' })
  .validator(LinkBatch)
  .handler(async ({ data }) => {
    await requireBoardWrite(data.boardId)
    const rows = await applyBatch(data.boardId, data.mutations, insertLink, updateLink, deleteLink)
    changed(data.boardId, 'links', data.source)
    return rows
  })

// ---------- API Keys ----------

// Note: listApiKeys/getApiKey (db helpers) are intentionally NOT exposed to the
// client as server fns — they return secret material. The Ask panel only ever
// upserts (encrypting first) and deletes keys.
//
// API keys belong to the signed-in user, not to the board: with several people
// sharing this instance, one user's key must not silently pay for another
// user's board.

export const upsertApiKeyFn = createServerFn({ method: 'POST' })
  .validator(z.object({
    provider: z.string().min(1),
    encryptedKey: z.string().min(1),
    baseUrl: z.string().nullish(),
  }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const ciphertext = await encryptApiKey(data.encryptedKey)
    return await upsertApiKey({
      ...data,
      id: crypto.randomUUID(),
      userId: user.id,
      encryptedKey: ciphertext,
    })
  })

export const deleteApiKeyFn = createServerFn({ method: 'POST' })
  .validator(z.object({ provider: z.string().min(1) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    return await deleteApiKey(user.id, data.provider)
  })
