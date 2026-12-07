import { describe, expect, it, vi } from 'vitest'

import {
  handleBoardKeyDown,
  handleBoardPaste,
  type BoardShortcutHandlers,
} from '#/components/canvas/boardShortcuts'

function makeHandlers(overrides: Partial<BoardShortcutHandlers> = {}): BoardShortcutHandlers {
  return {
    canEdit: false,
    hasDraftLink: false,
    selectedLinkId: 'link-1',
    selectedIds: new Set(['block-1']),
    aiOpen: false,
    undo: vi.fn(),
    redo: vi.fn(),
    toggleSearch: vi.fn(),
    toggleAi: vi.fn(),
    setSpaceHeld: vi.fn(),
    setTool: vi.fn(),
    toggleAssetsTab: vi.fn(),
    toggleMiniMap: vi.fn(),
    clearDraftLink: vi.fn(),
    clearSelectedLink: vi.fn(),
    closeAi: vi.fn(),
    clearSelection: vi.fn(),
    deleteLink: vi.fn(),
    unplaceBlocks: vi.fn(),
    pasteFiles: vi.fn(),
    pasteText: vi.fn(),
    ...overrides,
  }
}

function keyEvent(init: Partial<KeyboardEvent> & { key: string }): KeyboardEvent {
  return {
    key: init.key,
    code: init.code ?? '',
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
    target: init.target ?? null,
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent
}

describe('boardShortcuts viewer read-only enforcement', () => {
  it('treats Delete, Backspace, undo, redo, T, and C as no-ops for viewers', () => {
    const h = makeHandlers({ canEdit: false })

    handleBoardKeyDown(keyEvent({ key: 'Delete' }), h)
    handleBoardKeyDown(keyEvent({ key: 'Backspace' }), h)
    handleBoardKeyDown(keyEvent({ key: 'z', ctrlKey: true }), h)
    handleBoardKeyDown(keyEvent({ key: 'z', ctrlKey: true, shiftKey: true }), h)
    handleBoardKeyDown(keyEvent({ key: 'y', ctrlKey: true }), h)
    handleBoardKeyDown(keyEvent({ key: 't' }), h)
    handleBoardKeyDown(keyEvent({ key: 'c' }), h)

    expect(h.deleteLink).not.toHaveBeenCalled()
    expect(h.unplaceBlocks).not.toHaveBeenCalled()
    expect(h.undo).not.toHaveBeenCalled()
    expect(h.redo).not.toHaveBeenCalled()
    expect(h.setTool).not.toHaveBeenCalled()
  })

  it('keeps navigation, search, minimap, Ask, and Escape shortcuts active for viewers', () => {
    const h = makeHandlers({ canEdit: false, selectedLinkId: null })

    handleBoardKeyDown(keyEvent({ key: 'v' }), h)
    handleBoardKeyDown(keyEvent({ key: 'h' }), h)
    handleBoardKeyDown(keyEvent({ key: 'a' }), h)
    handleBoardKeyDown(keyEvent({ key: 'm' }), h)
    handleBoardKeyDown(keyEvent({ key: 'k', ctrlKey: true }), h)
    handleBoardKeyDown(keyEvent({ key: 'i', ctrlKey: true }), h)
    handleBoardKeyDown(keyEvent({ key: ' ', code: 'Space' }), h)
    handleBoardKeyDown(keyEvent({ key: 'Escape' }), h)

    expect(h.setTool).toHaveBeenCalledWith('move')
    expect(h.setTool).toHaveBeenCalledWith('hand')
    expect(h.toggleAssetsTab).toHaveBeenCalledTimes(1)
    expect(h.toggleMiniMap).toHaveBeenCalledTimes(1)
    expect(h.toggleSearch).toHaveBeenCalledTimes(1)
    expect(h.toggleAi).toHaveBeenCalledTimes(1)
    expect(h.setSpaceHeld).toHaveBeenCalledWith(true)
    expect(h.clearSelection).toHaveBeenCalledTimes(1)
  })

  it('ignores file and text paste events for viewers', () => {
    const h = makeHandlers({ canEdit: false })

    const filePaste = {
      target: null,
      preventDefault: vi.fn(),
      clipboardData: {
        files: [new File(['x'], 'a.txt', { type: 'text/plain' })],
        getData: () => '',
      },
    } as unknown as ClipboardEvent

    const textPaste = {
      target: null,
      preventDefault: vi.fn(),
      clipboardData: {
        files: [],
        getData: () => 'hello world',
      },
    } as unknown as ClipboardEvent

    handleBoardPaste(filePaste, h)
    handleBoardPaste(textPaste, h)

    expect(h.pasteFiles).not.toHaveBeenCalled()
    expect(h.pasteText).not.toHaveBeenCalled()
    expect(filePaste.preventDefault).not.toHaveBeenCalled()
    expect(textPaste.preventDefault).not.toHaveBeenCalled()
  })

  it('allows Delete, undo, redo, T, C, and paste for editors', () => {
    const h = makeHandlers({ canEdit: true, selectedLinkId: null })

    handleBoardKeyDown(keyEvent({ key: 'Delete' }), h)
    handleBoardKeyDown(keyEvent({ key: 'z', ctrlKey: true }), h)
    handleBoardKeyDown(keyEvent({ key: 'y', ctrlKey: true }), h)
    handleBoardKeyDown(keyEvent({ key: 't' }), h)
    handleBoardKeyDown(keyEvent({ key: 'c' }), h)

    expect(h.unplaceBlocks).toHaveBeenCalledWith(h.selectedIds)
    expect(h.undo).toHaveBeenCalledTimes(1)
    expect(h.redo).toHaveBeenCalledTimes(1)
    expect(h.setTool).toHaveBeenCalledWith('text')
    expect(h.setTool).toHaveBeenCalledWith('link')

    const textPaste = {
      target: null,
      preventDefault: vi.fn(),
      clipboardData: {
        files: [],
        getData: () => 'hello world',
      },
    } as unknown as ClipboardEvent

    handleBoardPaste(textPaste, h)
    expect(h.pasteText).toHaveBeenCalledWith('hello world')
  })
})
