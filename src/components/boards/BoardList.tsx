import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { MAX_BOARD_NAME_LENGTH } from '#/lib/boards/boards.functions'
import type { BoardRole } from '#/lib/boards/roles'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * The board grid's three states, pulled out of the `/boards` route so the
 * fetching decision is testable: an active fetch renders skeleton cards —
 * never the previous list — then either the empty state or the boards.
 *
 * `fetching` mirrors TanStack Query's `isFetching`: true during any active
 * fetch, including background refetches after a create, delete or share.
 */

export interface BoardListItem {
  id: string
  name: string
  role: BoardRole
  ownerEmail: string | null
}

const ROLE_LABEL: Record<BoardRole, string> = {
  owner: 'Owner',
  editor: 'Can edit',
  viewer: 'View only',
}

export function BoardList({
  fetching,
  boards,
  onShare,
  onRename,
  onDelete,
}: {
  fetching: boolean
  boards: BoardListItem[]
  onShare: (boardId: string) => void
  onRename: (boardId: string, name: string) => Promise<void> | void
  onDelete: (boardId: string) => Promise<void> | void
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [deletingBoard, setDeletingBoard] = useState<BoardListItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  const confirmDelete = async () => {
    if (!deletingBoard) return
    setDeleting(true)
    try {
      await onDelete(deletingBoard.id)
      setDeletingBoard(null)
    } finally {
      setDeleting(false)
    }
  }

  const startRename = (board: BoardListItem) => {
    setRenamingId(board.id)
    setDraftName(board.name.slice(0, MAX_BOARD_NAME_LENGTH))
    setRenameError(null)
  }

  const cancelRename = () => {
    setRenamingId(null)
    setDraftName('')
    setRenameError(null)
  }

  const submitRename = async (
    event: React.FormEvent,
    board: BoardListItem,
  ) => {
    event.preventDefault()
    const trimmed = draftName.trim().slice(0, MAX_BOARD_NAME_LENGTH)
    if (!trimmed) return
    if (trimmed === board.name) {
      cancelRename()
      return
    }
    setRenameError(null)
    setRenaming(true)
    try {
      await onRename(board.id, trimmed)
      setRenamingId(null)
      setDraftName('')
    } catch (caught) {
      setRenameError(
        caught instanceof Error ? caught.message : 'Could not rename board.',
      )
    } finally {
      setRenaming(false)
    }
  }

  if (fetching) {
    return (
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
        {[0, 1, 2].map((index) => (
          <li
            key={index}
            className="flex flex-col rounded-2xl border border-border bg-card p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="mt-2 h-3 w-40" />
            <div className="mt-4 flex gap-2">
              <Skeleton className="h-8 w-16 rounded-md" />
            </div>
          </li>
        ))}
      </ul>
    )
  }

  if (boards.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center">
        <p className="text-sm font-medium text-foreground">No boards yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Create your first board to start organising things.
        </p>
      </div>
    )
  }

  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {boards.map((board) => {
        const isRenaming = renamingId === board.id
        return (
          <li
            key={board.id}
            className="flex flex-col rounded-2xl border border-border bg-card p-5 transition-shadow hover:shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              {isRenaming ? (
                <form
                  onSubmit={(event) => void submitRename(event, board)}
                  className="flex min-w-0 flex-1 flex-col gap-2"
                >
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={draftName}
                      onChange={(event) =>
                        setDraftName(
                          event.target.value.slice(0, MAX_BOARD_NAME_LENGTH),
                        )
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          cancelRename()
                        }
                      }}
                      aria-label="Board name"
                      maxLength={MAX_BOARD_NAME_LENGTH}
                      className="h-8 min-w-0 flex-1"
                      autoFocus
                      disabled={renaming}
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={renaming || !draftName.trim()}
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={cancelRename}
                      disabled={renaming}
                    >
                      Cancel
                    </Button>
                  </div>
                  {renameError && (
                    <p role="alert" className="text-xs text-destructive">
                      {renameError}
                    </p>
                  )}
                </form>
              ) : (
                <Link
                  to="/boards/$boardId"
                  params={{ boardId: board.id }}
                  className="text-base font-bold text-foreground hover:underline"
                >
                  {board.name}
                </Link>
              )}
              <Badge variant="secondary">{ROLE_LABEL[board.role]}</Badge>
            </div>

            <p className="mt-1 text-xs text-muted-foreground">
              {board.ownerEmail ? `Owner ${board.ownerEmail}` : 'Shared board'}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Link to="/boards/$boardId" params={{ boardId: board.id }}>
                <Button type="button" variant="outline" size="sm">
                  Open
                </Button>
              </Link>
              {board.role === 'owner' && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => startRename(board)}
                  >
                    Rename
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onShare(board.id)}
                  >
                    Share
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeletingBoard(board)}
                  >
                    Delete
                  </Button>
                </>
              )}
            </div>
          </li>
        )
      })}
      </ul>

      <AlertDialog
        open={!!deletingBoard}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeletingBoard(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete “{deletingBoard?.name}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the board and everything on it. This
              action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              {deleting ? 'Deleting…' : 'Delete board'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
