import { useState } from 'react'

import { MAX_BOARD_NAME_LENGTH } from '#/lib/boards/boards.functions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export interface InlineBoardRenameFormProps {
  initialName: string
  onSubmit: (name: string) => Promise<void> | void
  onCancel: () => void
  layout?: 'stacked' | 'inline'
}

/**
 * Shared inline form for renaming a board (used in the boards grid and the
 * top-bar board switcher). Enforces `MAX_BOARD_NAME_LENGTH`, supports
 * Escape-to-cancel, and keeps the form open with an alert if saving fails.
 */
export function InlineBoardRenameForm({
  initialName,
  onSubmit,
  onCancel,
  layout = 'stacked',
}: InlineBoardRenameFormProps) {
  const [draftName, setDraftName] = useState(() =>
    initialName.slice(0, MAX_BOARD_NAME_LENGTH),
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = draftName.trim().slice(0, MAX_BOARD_NAME_LENGTH)
    if (!trimmed) return
    if (trimmed === initialName) {
      onCancel()
      return
    }
    setError(null)
    setSaving(true)
    try {
      await onSubmit(trimmed)
      onCancel()
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not rename board.',
      )
    } finally {
      setSaving(false)
    }
  }

  const controls = (
    <>
      <Input
        value={draftName}
        onChange={(event) =>
          setDraftName(event.target.value.slice(0, MAX_BOARD_NAME_LENGTH))
        }
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
        aria-label="Board name"
        maxLength={MAX_BOARD_NAME_LENGTH}
        className={
          layout === 'inline' ? 'h-7 w-44 text-xs' : 'h-8 min-w-0 flex-1'
        }
        autoFocus
        disabled={saving}
      />
      <Button type="submit" size="sm" disabled={saving || !draftName.trim()}>
        Save
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onCancel}
        disabled={saving}
      >
        Cancel
      </Button>
    </>
  )

  if (layout === 'inline') {
    return (
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex items-center gap-1.5"
      >
        {controls}
        {error && (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
      </form>
    )
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="flex min-w-0 flex-1 flex-col gap-2"
    >
      <div className="flex items-center gap-1.5">{controls}</div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
