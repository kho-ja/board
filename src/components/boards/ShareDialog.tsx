import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import {
  listBoardMembersFn,
  removeMemberFn,
  setMemberRoleFn,
  shareBoardFn,
} from '#/lib/boards/boards.functions'
import {
  UNKNOWN_ROLE_ERROR,
  isBoardRole,
  isShareableBoardRole,
  type BoardRole,
} from '#/lib/boards/roles'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export interface ShareDialogProps {
  boardId: string | null
  onClose: () => void
  onChanged?: () => void
}

export function ShareDialog({
  boardId,
  onClose,
  onChanged,
}: ShareDialogProps) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<BoardRole>('editor')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const membersQuery = useQuery({
    queryKey: ['board-members', boardId],
    queryFn: () => listBoardMembersFn({ data: { boardId: boardId! } }),
    enabled: !!boardId,
  })

  const share = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!boardId) return
    setError(null)
    if (!isShareableBoardRole(role)) {
      setError(UNKNOWN_ROLE_ERROR)
      return
    }
    setPending(true)
    try {
      await shareBoardFn({ data: { boardId, email, role } })
      setEmail('')
      await membersQuery.refetch()
      onChanged?.()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not share.')
    } finally {
      setPending(false)
    }
  }

  const changeRole = async (userId: string, next: BoardRole) => {
    if (!boardId) return
    setError(null)
    if (!isBoardRole(next)) {
      setError(UNKNOWN_ROLE_ERROR)
      return
    }
    try {
      await setMemberRoleFn({ data: { boardId, userId, role: next } })
      await membersQuery.refetch()
      onChanged?.()
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not update role.',
      )
    }
  }

  const remove = async (userId: string) => {
    if (!boardId) return
    setError(null)
    try {
      await removeMemberFn({ data: { boardId, userId } })
      await membersQuery.refetch()
      onChanged?.()
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not remove member.',
      )
    }
  }

  return (
    <Dialog
      open={!!boardId}
      onOpenChange={(next) => {
        if (!next) {
          setError(null)
          onClose()
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share this board</DialogTitle>
          <DialogDescription>
            People you add here can open this board. Viewers cannot change
            anything.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={share} className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="share-email">Email</Label>
            <Input
              id="share-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@example.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="share-role">Role</Label>
            <Select
              value={role}
              onValueChange={(value) => {
                if (isShareableBoardRole(value)) {
                  setError(null)
                  setRole(value)
                } else {
                  setError(UNKNOWN_ROLE_ERROR)
                }
              }}
            >
              <SelectTrigger id="share-role" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="editor">Can edit</SelectItem>
                <SelectItem value="viewer">View only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" className="w-full" disabled={pending}>
            Add person
          </Button>
        </form>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">
            People with access
          </p>
          {(membersQuery.data ?? []).map((member) => (
            <div
              key={member.userId}
              className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-foreground">
                  {member.name || member.email}
                </p>
                {member.name && (
                  <p className="truncate text-xs text-muted-foreground">
                    {member.email}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Select
                  value={member.role}
                  onValueChange={(value) => {
                    if (isBoardRole(value)) {
                      void changeRole(member.userId, value)
                    } else {
                      setError(UNKNOWN_ROLE_ERROR)
                    }
                  }}
                >
                  <SelectTrigger className="w-28" size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="owner">Owner</SelectItem>
                    <SelectItem value="editor">Can edit</SelectItem>
                    <SelectItem value="viewer">View only</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void remove(member.userId)}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
