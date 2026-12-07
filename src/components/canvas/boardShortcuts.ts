import type { Tool } from './tools'

export interface BoardShortcutHandlers {
  canEdit: boolean
  hasDraftLink: boolean
  selectedLinkId: string | null
  selectedIds: ReadonlySet<string>
  aiOpen: boolean
  undo: () => void
  redo: () => void
  toggleSearch: () => void
  toggleAi: () => void
  setSpaceHeld: (held: boolean) => void
  setTool: (tool: Tool) => void
  toggleAssetsTab: () => void
  toggleMiniMap: () => void
  clearDraftLink: () => void
  clearSelectedLink: () => void
  closeAi: () => void
  clearSelection: () => void
  deleteLink: (linkId: string) => void
  unplaceBlocks: (ids: ReadonlySet<string>) => void
  pasteFiles: (files: File[]) => void
  pasteText: (text: string) => void
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false
  }
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable
  )
}

export function handleBoardKeyDown(
  event: KeyboardEvent,
  h: BoardShortcutHandlers,
): void {
  const mod = event.metaKey || event.ctrlKey
  // Ask owns its own inputs, so its toggle must stay reachable: with focus in
  // the chat search box or composer, the isTypingTarget() guard used to swallow
  // Ctrl+I entirely, which read as "the panel won't close".
  if (isTypingTarget(event.target) && !(mod && event.key.toLowerCase() === 'i')) {
    return
  }

  if (mod) {
    const key = event.key.toLowerCase()
    if (key === 'z') {
      if (!h.canEdit) return
      event.preventDefault()
      if (event.shiftKey) h.redo()
      else h.undo()
      return
    }
    if (key === 'y') {
      if (!h.canEdit) return
      event.preventDefault()
      h.redo()
      return
    }
    if (key === 'k') {
      event.preventDefault()
      h.toggleSearch()
      return
    }
    if (key === 'i') {
      event.preventDefault()
      h.toggleAi()
      return
    }
    if (event.altKey) return
  } else if (event.altKey) {
    return
  }

  if (event.code === 'Space') {
    event.preventDefault()
    h.setSpaceHeld(true)
    return
  }

  const key = event.key.toLowerCase()
  if (key === 'v') h.setTool('move')
  else if (key === 'h') h.setTool('hand')
  else if (key === 't' && h.canEdit) h.setTool('text')
  else if (key === 'c' && h.canEdit) h.setTool('link')
  else if (key === 'a') {
    h.toggleAssetsTab()
  } else if (key === 'm') {
    h.toggleMiniMap()
  } else if (key === 'escape') {
    if (h.hasDraftLink) {
      h.clearDraftLink()
    } else if (h.selectedLinkId) {
      h.clearSelectedLink()
    } else if (h.aiOpen) {
      h.closeAi()
    } else {
      h.setTool('move')
      h.clearSelection()
    }
  }

  if (h.canEdit && (key === 'backspace' || key === 'delete')) {
    if (h.selectedLinkId) {
      event.preventDefault()
      h.deleteLink(h.selectedLinkId)
    } else if (h.selectedIds.size > 0) {
      event.preventDefault()
      h.unplaceBlocks(h.selectedIds)
    }
  }
}

export type BoardPasteHandlers = Pick<
  BoardShortcutHandlers,
  'canEdit' | 'pasteFiles' | 'pasteText'
>

export function handleBoardPaste(
  event: ClipboardEvent,
  h: BoardPasteHandlers,
): void {
  if (!h.canEdit || isTypingTarget(event.target)) return
  const clipboardData = event.clipboardData
  if (!clipboardData) return

  if (clipboardData.files && clipboardData.files.length > 0) {
    event.preventDefault()
    h.pasteFiles(Array.from(clipboardData.files))
    return
  }

  const text = clipboardData.getData('text/plain')
  if (text && text.trim()) {
    event.preventDefault()
    h.pasteText(text.trim())
  }
}
