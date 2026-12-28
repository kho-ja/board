import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'

import { BlockShell } from '#/components/canvas/BlockShell'
import { BoardAccessProvider } from '#/components/boards/BoardAccessProvider'
import { ViewportProvider } from '#/components/canvas/ViewportProvider'
import type { ObservableBlock, ObservablePlacement } from '#/components/canvas/BlockShell'
import type { BoardRole } from '#/lib/boards/roles'
import type { FileBlockData, FileGroupBlockData, ObjectBlockData, SchemaDef, TextBlockData } from '#/types'

afterEach(cleanup)

function renderShell(view?: FileBlockData['view']) {
  const block: ObservableBlock = {
    id: 'badge-1',
    kind: 'file',
    schemaVersion: '1',
    data: {
      kind: 'file',
      name: 'badge.svg',
      size: 512,
      mimeType: 'image/svg+xml',
      content: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"></svg>',
      view,
    } satisfies FileBlockData,
  }
  const placement: ObservablePlacement = { blockId: 'badge-1', positionX: 0, positionY: 0 }
  const onBlockViewChange = vi.fn()
  const utils = render(
    <ViewportProvider>
      <BlockShell
        block={block}
        placement={placement}
        onDragEnd={() => {}}
        onBlockViewChange={onBlockViewChange}
      />
    </ViewportProvider>,
  )
  const shell = utils.container.querySelector('.block-shell')!
  return { block, onBlockViewChange, utils, shell }
}

describe('BlockShell view context menu (M17)', () => {
  it('opens on right-click of a file block with the three views and the active one checked', () => {
    const { shell } = renderShell('content')
    fireEvent.contextMenu(shell, { clientX: 40, clientY: 40 })

    const items = screen
      .getAllByRole('menuitemradio')
      .map((el) => ({ label: el.textContent!.replace('✓', '').trim(), checked: el.getAttribute('aria-checked') }))
    expect(items).toEqual([
      { label: 'Card', checked: 'false' },
      { label: 'Content', checked: 'true' },
      { label: 'Meta', checked: 'false' },
    ])
  })

  it('falls back the menu check to the kind default when no view is stored', () => {
    const { shell } = renderShell()
    fireEvent.contextMenu(shell, { clientX: 40, clientY: 40 })
    const checked = screen
      .getAllByRole('menuitemradio')
      .find((el) => el.getAttribute('aria-checked') === 'true')
    expect(checked?.textContent).toContain('Card')
  })

  it('reports the picked view and closes the menu', async () => {
    const { shell, onBlockViewChange } = renderShell()
    fireEvent.contextMenu(shell, { clientX: 40, clientY: 40 })
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Meta/ }))

    expect(onBlockViewChange).toHaveBeenCalledTimes(1)
    expect(onBlockViewChange).toHaveBeenCalledWith('badge-1', 'meta')
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull()
    })
  })

  it('targets the clicked text block without offering file views', () => {
    const onDuplicate = vi.fn()
    const { shell } = renderBlockWithRole('editor', {
      id: 'note-1', kind: 'text', schemaVersion: '1',
      data: { kind: 'text', markdown: '# Note' },
    }, { onDuplicate })
    fireEvent.contextMenu(shell)
    expect(screen.queryByRole('menuitemradio')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }))
    expect(onDuplicate).toHaveBeenCalledWith('note-1')
  })
})

function renderBlockWithRole(
  role: BoardRole,
  block: ObservableBlock,
  extraProps: Partial<React.ComponentProps<typeof BlockShell>> = {},
) {
  const placement: ObservablePlacement = { blockId: block.id, positionX: 100, positionY: 200 }
  const onSelect = vi.fn()
  const onDragMove = vi.fn()
  const onDragEnd = vi.fn()
  const onCommitText = vi.fn()
  const onStartConnect = vi.fn()
  const onConnectClick = vi.fn()
  const onBlockViewChange = vi.fn()
  const onGroupViewChange = vi.fn()
  const onEditSchema = vi.fn()

  const utils = render(
    <BoardAccessProvider role={role}>
      <ViewportProvider>
        <BlockShell
          block={block}
          placement={placement}
          onSelect={onSelect}
          onDragMove={onDragMove}
          onDragEnd={onDragEnd}
          onCommitText={onCommitText}
          onStartConnect={onStartConnect}
          onConnectClick={onConnectClick}
          onBlockViewChange={onBlockViewChange}
          onGroupViewChange={onGroupViewChange}
          onEditSchema={onEditSchema}
          {...extraProps}
        />
      </ViewportProvider>
    </BoardAccessProvider>,
  )
  const shell = utils.container.querySelector('.block-shell') as HTMLElement
  return {
    shell,
    utils,
    onSelect,
    onDragMove,
    onDragEnd,
    onCommitText,
    onStartConnect,
    onConnectClick,
    onBlockViewChange,
    onGroupViewChange,
    onEditSchema,
  }
}

describe('BlockShell viewer read-only enforcement', () => {
  const textBlock: ObservableBlock = {
    id: 'text-1',
    kind: 'text',
    schemaVersion: '1',
    data: { kind: 'text', markdown: 'Read-only note' } satisfies TextBlockData,
  }

  const fileBlock: ObservableBlock = {
    id: 'file-1',
    kind: 'file',
    schemaVersion: '1',
    data: {
      kind: 'file',
      name: 'doc.txt',
      size: 120,
      mimeType: 'text/plain',
      content: 'hello',
    } satisfies FileBlockData,
  }

  const groupBlock: ObservableBlock = {
    id: 'group-1',
    kind: 'file-group',
    schemaVersion: '1',
    data: {
      kind: 'file-group',
      name: 'Docs',
      currentView: 'card',
    } satisfies FileGroupBlockData,
  }

  const customSchema: SchemaDef = {
    id: 'schema-person',
    name: 'Person',
    fields: [{ id: 'f1', name: 'Name', fieldType: 'text' }],
  }

  const objectBlock: ObservableBlock = {
    id: 'obj-1',
    kind: 'schema-person',
    schemaVersion: '1',
    data: {
      kind: 'schema-person',
      schemaId: 'schema-person',
      values: { f1: 'Ada' },
    } satisfies ObjectBlockData,
  }

  it('allows viewers to select a block on click without starting a drag', () => {
    const { shell, onSelect, onDragMove, onDragEnd } = renderBlockWithRole('viewer', textBlock)

    fireEvent.pointerDown(shell, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    expect(onSelect).toHaveBeenCalledWith('text-1')
    expect(shell.classList.contains('is-dragging')).toBe(false)

    fireEvent.pointerMove(shell, { pointerId: 1, clientX: 80, clientY: 90 })
    fireEvent.pointerUp(shell, { pointerId: 1, clientX: 80, clientY: 90 })

    expect(onDragMove).not.toHaveBeenCalled()
    expect(onDragEnd).not.toHaveBeenCalled()
  })

  it('blocks inline text editing on double-click for viewers', () => {
    const { shell } = renderBlockWithRole('viewer', textBlock)

    expect(shell.getAttribute('title')).toBeNull()
    fireEvent.doubleClick(shell)

    expect(shell.querySelector('textarea')).toBeNull()
    expect(shell.classList.contains('is-editing')).toBe(false)
  })

  it('starts a new connection from the clicked block during an existing draft', () => {
    const { shell, onConnectClick } = renderBlockWithRole('editor', textBlock, { isConnecting: true })
    fireEvent.contextMenu(shell)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Connect from here' }))
    expect(onConnectClick).toHaveBeenCalledWith(textBlock.id, true)
  })

  it('removes only the placement without deleting the block', () => {
    const onUnplace = vi.fn()
    const onDeleteBlock = vi.fn()
    const { shell } = renderBlockWithRole('editor', fileBlock, { onUnplace, onDeleteBlock })
    fireEvent.contextMenu(shell)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from board' }))
    expect(onUnplace).toHaveBeenCalledWith(fileBlock.id)
    expect(onDeleteBlock).not.toHaveBeenCalled()
  })

  it('switches group layouts independently of file views', () => {
    const { shell, onGroupViewChange, onBlockViewChange } = renderBlockWithRole('editor', groupBlock)
    fireEvent.contextMenu(shell)
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'List' }))
    expect(onGroupViewChange).toHaveBeenCalledWith(groupBlock.id, 'list')
    expect(onBlockViewChange).not.toHaveBeenCalled()
  })

  it('opens the type schema for an object', () => {
    const { shell, onEditSchema } = renderBlockWithRole('editor', objectBlock, { schema: customSchema })
    fireEvent.contextMenu(shell)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit type schema' }))
    expect(onEditSchema).toHaveBeenCalledWith(customSchema)
  })

  it.each([false, true])('respects permanent deletion confirmation %s', (confirmed) => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(confirmed)
    const onDeleteBlock = vi.fn()
    try {
      const { shell } = renderBlockWithRole('editor', groupBlock, { onDeleteBlock })
      fireEvent.contextMenu(shell)
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete permanently' }))
      expect(confirm).toHaveBeenCalledOnce()
      expect(onDeleteBlock).toHaveBeenCalledTimes(confirmed ? 1 : 0)
    } finally {
      confirm.mockRestore()
    }
  })

  it('blocks double-click group view toggle and schema editing for viewers', () => {
    const groupRes = renderBlockWithRole('viewer', groupBlock, { members: [fileBlock] })
    fireEvent.doubleClick(groupRes.shell)
    expect(groupRes.onGroupViewChange).not.toHaveBeenCalled()
    // Group header view toggle should not mutate either
    const listBtn = groupRes.utils.container.querySelector('.view-selector-btn')
    if (listBtn) {
      fireEvent.click(listBtn)
    }
    expect(groupRes.onGroupViewChange).not.toHaveBeenCalled()
    // Group member items should not be draggable for viewers
    const memberBtn = groupRes.utils.container.querySelector('.file-group-member')
    expect(memberBtn?.getAttribute('draggable')).toBe('false')

    const objRes = renderBlockWithRole('viewer', objectBlock, { schema: customSchema })
    fireEvent.doubleClick(objRes.shell)
    expect(objRes.onEditSchema).not.toHaveBeenCalled()
  })

  it('hides connection ports and ignores link clicks for viewers', () => {
    const { shell, utils, onStartConnect, onConnectClick } = renderBlockWithRole('viewer', textBlock, {
      tool: 'link',
      isConnecting: true,
    })

    expect(utils.container.querySelectorAll('.block-port')).toHaveLength(0)
    fireEvent.pointerDown(shell, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    expect(onConnectClick).not.toHaveBeenCalled()
    expect(onStartConnect).not.toHaveBeenCalled()
  })

  it('does not open the persisted view context menu on right-click for viewers', () => {
    const { shell, onBlockViewChange } = renderBlockWithRole('viewer', fileBlock)

    fireEvent.contextMenu(shell, { clientX: 40, clientY: 40 })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onBlockViewChange).not.toHaveBeenCalled()
  })

  it('retains drag, inline edit, ports, and context menu for editors', () => {
    const { shell, utils, onDragEnd, onStartConnect } = renderBlockWithRole('editor', textBlock)

    // Ports rendered and interactive
    const ports = utils.container.querySelectorAll('.block-port')
    expect(ports).toHaveLength(4)
    fireEvent.pointerDown(ports[0], { button: 0, pointerId: 2, clientX: 5, clientY: 5 })
    expect(onStartConnect).toHaveBeenCalledWith('text-1', 'top', { x: 5, y: 5 })

    // Drag works
    fireEvent.pointerDown(shell, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    expect(shell.classList.contains('is-dragging')).toBe(true)
    fireEvent.pointerUp(shell, { pointerId: 1, clientX: 50, clientY: 60 })
    expect(onDragEnd).toHaveBeenCalledTimes(1)

    // Double-click enters inline text editor
    fireEvent.doubleClick(shell)
    expect(shell.querySelector('textarea')).not.toBeNull()
  })
})