import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { requireBoardAccess } from '#/lib/auth/guards.server'
import { ticket } from './storage.server'

export const uploadUrl = createServerFn({ method: 'POST' })
  .validator(z.object({ board: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { user } = await requireBoardAccess(data.board, 'editor')
    return ticket(new URLSearchParams({ board: data.board }), user.id, 'PUT')
  })
