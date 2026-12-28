import { useState } from 'react'
import type { Vec } from '#/types'

export function useDraftLink(placements: ReadonlyMap<string, unknown>) {
  const [draft, setDraft] = useState<{ fromBlockId: string; currentPos: Vec } | null>(null)
  // Discard before rendering so undoing removal cannot revive an old gesture.
  if (draft && !placements.has(draft.fromBlockId)) setDraft(null)
  return [draft, setDraft] as const
}
