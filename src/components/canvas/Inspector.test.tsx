import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { BoardAccessProvider } from '#/components/boards/BoardAccessProvider'
import { Inspector } from '#/components/canvas/Inspector'
import type { ObservableBlock, ObservablePlacement } from '#/components/canvas/BlockShell'
import type { BoardRole } from '#/lib/boards/roles'
import type {
  FileGroupBlockData,
  ObjectBlockData,
  ObservableLink,
  SchemaDef,
  TextBlockData,
} from '#/types'

afterEach(cleanup)

const textBlock: ObservableBlock = {
  id: 'block-text-1',
  kind: 'text',
  schemaVersion: '1',
  data: { kind: 'text', markdown: 'Hello world' } satisfies TextBlockData,
}

const textPlacement: ObservablePlacement = {
  blockId: 'block-text-1',
  positionX: 120,
  positionY: 240,
}

const groupBlock: ObservableBlock = {
  id: 'block-group-1',
  kind: 'file-group',
  schemaVersion: '1',
  data: { kind: 'file-group', name: 'Design Docs', currentView: 'card' } satisfies FileGroupBlockData,
}

const personSchema: SchemaDef = {
  id: 'schema-person',
  name: 'Person',
  fields: [
    { id: 'f-name', name: 'Name', fieldType: 'text' },
    { id: 'f-age', name: 'Age', fieldType: 'number' },
    { id: 'f-active', name: 'Active', fieldType: 'boolean' },
  ],
}

const objectBlock: ObservableBlock = {
  id: 'block-obj-1',
  kind: 'schema-person',
  schemaVersion: '1',
  data: {
    kind: 'schema-person',
    schemaId: 'schema-person',
    values: { 'f-name': 'Ada', 'f-age': 36, 'f-active': true },
  } satisfies ObjectBlockData,
}

const sampleLink: ObservableLink = {
  id: 'link-1',
  blockAId: 'block-text-1',
  blockBId: 'block-obj-1',
  type: 'depends-on',
  label: 'Requires',
}

function renderInspector(
  role: BoardRole,
  props: Partial<React.ComponentProps<typeof Inspector>>,
) {
  const callbacks = {
    onUpdatePosition: vi.fn(),
    onUnplace: vi.fn(),
    onDeleteGroup: vi.fn(),
    onDeleteBlock: vi.fn(),
    onDeleteBlocks: vi.fn(),
    onRenameGroup: vi.fn(),
    onUpdateObjectValues: vi.fn(),
    onEditSchema: vi.fn(),
    onAlignSelected: vi.fn(),
    onDistributeSelected: vi.fn(),
    onDeleteLink: vi.fn(),
    onUpdateLinkType: vi.fn(),
    onUpdateLinkLabel: vi.fn(),
  }

  const utils = render(
    <BoardAccessProvider role={role}>
      <Inspector selected={[]} {...callbacks} {...props} />
    </BoardAccessProvider>,
  )

  return { utils, ...callbacks }
}

describe('Inspector viewer read-only enforcement', () => {
  it('shows block metadata and read-only coordinates while hiding mutating actions for viewers', () => {
    const { onUpdatePosition } = renderInspector('viewer', {
      selected: [{ block: textBlock, placement: textPlacement }],
    })

    expect(screen.getByText('Hello world')).toBeTruthy()
    const xInput = screen.getByLabelText('X position') as HTMLInputElement
    const yInput = screen.getByLabelText('Y position') as HTMLInputElement
    expect(xInput.disabled).toBe(true)
    expect(yInput.disabled).toBe(true)
    expect(xInput.value).toBe('120')
    expect(yInput.value).toBe('240')

    fireEvent.blur(xInput)
    expect(onUpdatePosition).not.toHaveBeenCalled()

    expect(screen.queryByRole('button', { name: /Remove from board/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete/i })).toBeNull()
  })

  it('keeps custom object fields inspectable but disabled and hides Edit schema for viewers', () => {
    const { onUpdateObjectValues } = renderInspector('viewer', {
      selected: [{ block: objectBlock, placement: { blockId: objectBlock.id, positionX: 10, positionY: 20 } }],
      types: [personSchema],
    })

    const nameInput = screen.getByLabelText('Name') as HTMLInputElement
    const ageInput = screen.getByLabelText('Age') as HTMLInputElement
    expect(nameInput.value).toBe('Ada')
    expect(nameInput.disabled).toBe(true)
    expect(ageInput.value).toBe('36')
    expect(ageInput.disabled).toBe(true)

    const checkbox = screen.getByRole('checkbox')
    expect(checkbox.getAttribute('aria-disabled') === 'true' || (checkbox as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(nameInput, { target: { value: 'Grace' } })
    expect(onUpdateObjectValues).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Edit schema/i })).toBeNull()
  })

  it('disables group rename and hides Delete group for viewers', () => {
    const { onRenameGroup } = renderInspector('viewer', {
      selected: [{ block: groupBlock, placement: { blockId: groupBlock.id, positionX: 0, positionY: 0 } }],
      membersByGroup: new Map([[groupBlock.id, [textBlock]]]),
    })

    const nameInput = screen.getByLabelText('Name') as HTMLInputElement
    expect(nameInput.value).toBe('Design Docs')
    expect(nameInput.disabled).toBe(true)
    expect(screen.getByText('1 file')).toBeTruthy()

    fireEvent.blur(nameInput)
    expect(onRenameGroup).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Delete group/i })).toBeNull()
  })

  it('hides align, distribute, remove, and delete actions in multi-selection for viewers', () => {
    renderInspector('viewer', {
      selected: [
        { block: textBlock, placement: textPlacement },
        { block: objectBlock, placement: { blockId: objectBlock.id, positionX: 50, positionY: 50 } },
      ],
      types: [personSchema],
    })

    expect(screen.getByText('blocks selected')).toBeTruthy()
    expect(screen.queryByRole('group', { name: /Align selection/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Distribute H/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove 2 from board/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete 2 assets/i })).toBeNull()
  })

  it('renders selected link details read-only and hides Delete connection for viewers', () => {
    const { onUpdateLinkLabel } = renderInspector('viewer', {
      selected: [],
      selectedLink: { link: sampleLink, blockA: textBlock, blockB: objectBlock },
    })

    expect(screen.getByText('Hello world')).toBeTruthy()
    const labelInput = screen.getByLabelText('Label') as HTMLInputElement
    expect(labelInput.value).toBe('Requires')
    expect(labelInput.disabled).toBe(true)

    const typeTrigger = screen.getByLabelText('Type') as HTMLButtonElement
    expect(typeTrigger.disabled || typeTrigger.getAttribute('aria-disabled') === 'true').toBe(true)

    fireEvent.blur(labelInput)
    expect(onUpdateLinkLabel).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Delete connection/i })).toBeNull()
  })

  it('keeps Inspector controls enabled for editors', () => {
    const { onUnplace } = renderInspector('editor', {
      selected: [{ block: textBlock, placement: textPlacement }],
    })

    const xInput = screen.getByLabelText('X position') as HTMLInputElement
    expect(xInput.disabled).toBe(false)

    const removeBtn = screen.getByRole('button', { name: /Remove from board/i })
    fireEvent.click(removeBtn)
    expect(onUnplace).toHaveBeenCalledWith('block-text-1')
  })
})
