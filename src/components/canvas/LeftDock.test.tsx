import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { BoardAccessProvider } from '#/components/boards/BoardAccessProvider'
import { LeftDock } from '#/components/canvas/LeftDock'
import type { ObservableBlock, ObservablePlacement } from '#/components/canvas/BlockShell'
import type { BoardRole } from '#/lib/boards/roles'
import type { FileBlockData, SchemaDef, TextBlockData } from '#/types'

afterEach(cleanup)

const placedBlock: ObservableBlock = {
  id: 'placed-1',
  kind: 'text',
  schemaVersion: '1',
  data: { kind: 'text', markdown: 'Welcome note' } satisfies TextBlockData,
}

const placedPlacement: ObservablePlacement = {
  blockId: 'placed-1',
  positionX: 40,
  positionY: 80,
}

const unplacedAsset: ObservableBlock = {
  id: 'asset-1',
  kind: 'file',
  schemaVersion: '1',
  data: {
    kind: 'file',
    name: 'spec.pdf',
    size: 2048,
    mimeType: 'application/pdf',
    content: '',
  } satisfies FileBlockData,
}

const customType: SchemaDef = {
  id: 'type-task',
  name: 'Task',
  fields: [{ id: 'f1', name: 'Title', fieldType: 'text' }],
}

function renderLeftDock(
  role: BoardRole,
  extraProps: Partial<React.ComponentProps<typeof LeftDock>> = {},
) {
  const callbacks = {
    onSelect: vi.fn(),
    onPlaceAsset: vi.fn(),
    onDeleteAsset: vi.fn(),
    onPickFiles: vi.fn(),
    onOpenSchemaCreator: vi.fn(),
    onCreateInstance: vi.fn(),
    onDeleteType: vi.fn(),
  }

  const utils = render(
    <BoardAccessProvider role={role}>
      <LeftDock
        placed={[{ block: placedBlock, placement: placedPlacement }]}
        unplaced={[unplacedAsset]}
        types={[customType]}
        selectedIds={new Set()}
        {...callbacks}
        {...extraProps}
      />
    </BoardAccessProvider>,
  )

  return { utils, ...callbacks }
}

describe('LeftDock viewer read-only enforcement', () => {
  it('allows viewers to browse and select placed layers', () => {
    const { onSelect } = renderLeftDock('viewer', { activeTab: 'layers' })

    fireEvent.click(screen.getByText('Welcome note'))
    expect(onSelect).toHaveBeenCalledWith('placed-1')
  })

  it('hides asset mutation controls and blocks keyboard place/delete for viewers', () => {
    const { utils, onPlaceAsset, onDeleteAsset } = renderLeftDock('viewer', {
      activeTab: 'assets',
    })

    expect(screen.getByText('spec.pdf')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /\+ Place/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Place files/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete spec\.pdf/i })).toBeNull()

    const assetRow = utils.container.querySelector('.asset-row') as HTMLElement
    expect(assetRow.getAttribute('draggable')).toBe('false')

    const listbox = screen.getByRole('listbox', { name: /Unplaced assets/i })
    fireEvent.keyDown(listbox, { key: 'Enter' })
    fireEvent.keyDown(listbox, { key: ' ' })
    fireEvent.keyDown(listbox, { key: 'Delete' })
    fireEvent.keyDown(listbox, { key: 'Delete' })
    fireEvent.keyDown(listbox, { key: 'Backspace' })

    expect(onPlaceAsset).not.toHaveBeenCalled()
    expect(onDeleteAsset).not.toHaveBeenCalled()
  })

  it('keeps custom types browsable while hiding create, add, edit, and delete actions for viewers', () => {
    renderLeftDock('viewer', { activeTab: 'types' })

    expect(screen.getByText('Task')).toBeTruthy()
    expect(screen.getByText('Title')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /\+ New Type/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /\+ Add to board/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Edit$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Delete$/i })).toBeNull()
  })

  it('retains asset and type actions for editors', () => {
    const { onPlaceAsset } = renderLeftDock('editor', { activeTab: 'assets' })

    const placeBtn = screen.getByRole('button', { name: /Place spec\.pdf on board/i })
    fireEvent.click(placeBtn)
    expect(onPlaceAsset).toHaveBeenCalledWith('asset-1')
  })
})
