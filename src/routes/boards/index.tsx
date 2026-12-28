import { boardListQuery, loadBoardList } from '#/lib/boards/board-list-query'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { BoardList } from '#/components/boards/BoardList'
import { ShareDialog } from '#/components/boards/ShareDialog'
import {
  MAX_BOARD_NAME_LENGTH,
  createBoardFn,
  deleteBoardFn,
  renameBoardFn,
} from '#/lib/boards/boards.functions'
import { currentUserFn } from '#/lib/auth/auth.functions'
import { signOut } from '#/lib/auth/sign-out'
import { BOARD_NOT_FOUND } from '#/lib/boards/board-errors'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/**
 * The board list —Ethe app's home after signing in.
 *
 * A board is a unit of isolation: it owns its blocks, connections, types and
 * views, and it is shared with other people through explicit memberships.
 */

export const Route = createFileRoute('/boards/')({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  loader: async ({ context }) => {
    const user = await currentUserFn()
    if (!user) {
      throw redirect({ to: '/login', search: { redirect: undefined } })
    }
    await loadBoardList(context.queryClient)
    return { user }
  },
  component: BoardsPage,
})

function BoardsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = Route.useLoaderData()
  const search = Route.useSearch()

  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [redirectError, setRedirectError] = useState<string | null>(
    search.error ?? null,
  )
  const [pending, setPending] = useState(false)
  const [sharing, setSharing] = useState<string | null>(null)

  // The $boardId loader lands here with an error param when a board is
  // missing or inaccessible. Keep the message for this visit, but strip it
  // from the URL so a refresh or shared link doesn't resurrect the banner.
  useEffect(() => {
    if (!search.error) return
    setRedirectError(search.error)
    void navigate({ to: '/boards', search: { error: undefined }, replace: true })
  }, [search.error, navigate])

  const boardsQuery = useQuery(boardListQuery)

  const boards = boardsQuery.data ?? []

  const createBoard = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setRedirectError(null)
    setPending(true)
    try {
      const board = await createBoardFn({ data: { name: newName } })
      setNewName('')
      await queryClient.invalidateQueries({ queryKey: ['boards'] })
      await navigate({ to: '/boards/$boardId', params: { boardId: board.id } })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create board.')
    } finally {
      setPending(false)
    }
  }

  const renameBoard = async (boardId: string, name: string) => {
    setError(null)
    setRedirectError(null)
    await renameBoardFn({ data: { boardId, name } })
    await queryClient.invalidateQueries({ queryKey: ['boards'] })
  }

  const removeBoard = async (boardId: string) => {
    setError(null)
    setRedirectError(null)
    try {
      await deleteBoardFn({ data: { boardId } })
      await queryClient.invalidateQueries({ queryKey: ['boards'] })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not delete board.')
    }
  }

  const handleSignOut = async () => {
    await signOut({ queryClient, navigate })
  }

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="brand-mark" aria-hidden="true" />
            <div>
              <p className="text-sm font-extrabold leading-none text-foreground">
                Kho-ja
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Boards</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {user.name || user.email}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => void handleSignOut()}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-6 py-10">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
              Your boards
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Each board keeps its own blocks, connections and types.
            </p>
          </div>

          <form onSubmit={createBoard} className="flex items-center gap-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New board name"
              className="w-48"
              aria-label="New board name"
              maxLength={MAX_BOARD_NAME_LENGTH}
            />
            <Button type="submit" disabled={pending || !newName.trim()}>
              New board
            </Button>
          </form>
        </div>

        {(redirectError || error) && (
          <p
            role="alert"
            className="mb-6 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error ??
              (redirectError === BOARD_NOT_FOUND
                ? 'That board could not be found, or you do not have access to it.'
                : redirectError)}
          </p>
        )}

        <BoardList
          fetching={boardsQuery.isFetching}
          boards={boards}
          onShare={setSharing}
          onRename={renameBoard}
          onDelete={(boardId) => removeBoard(boardId)}
        />
      </div>

      <ShareDialog
        boardId={sharing}
        onClose={() => setSharing(null)}
        onChanged={() =>
          queryClient.invalidateQueries({ queryKey: ['boards'] })
        }
      />
    </main>
  )
}
