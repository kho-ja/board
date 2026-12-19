import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'

import { BoardAccessProvider } from '#/components/boards/BoardAccessProvider'
import { Canvas } from '#/components/canvas/Canvas'
import { ViewportProvider } from '#/components/canvas/ViewportProvider'
import type { BoardRole } from '#/lib/boards/roles'

afterEach(cleanup)

function renderCanvas(role: BoardRole) {
  const containerRef = createRef<HTMLDivElement>()
  const onPress = vi.fn()
  const onMarquee = vi.fn()
  const onImportFiles = vi.fn()
  const onPlaceBlockAt = vi.fn()
  const onRemoveFromGroup = vi.fn()

  const utils = render(
    <BoardAccessProvider role={role}>
      <ViewportProvider>
        <Canvas
          containerRef={containerRef}
          tool="move"
          forcePan={false}
          onPress={onPress}
          onMarquee={onMarquee}
          onImportFiles={onImportFiles}
          onPlaceBlockAt={onPlaceBlockAt}
          onRemoveFromGroup={onRemoveFromGroup}
        >
          <div />
        </Canvas>
      </ViewportProvider>
    </BoardAccessProvider>,
  )

  const viewport = utils.container.querySelector('.canvas-viewport') as HTMLElement
  return { viewport, onImportFiles, onPlaceBlockAt, onRemoveFromGroup }
}

describe('Canvas viewer read-only enforcement', () => {
  it('ignores file and block drops on the canvas for viewers', () => {
    const { viewport, onImportFiles, onPlaceBlockAt } = renderCanvas('viewer')

    const file = new File(['hello'], 'note.txt', { type: 'text/plain' })
    const fileDataTransfer = {
      types: ['Files'],
      files: [file],
      getData: () => '',
    }

    fireEvent.dragEnter(viewport, { dataTransfer: fileDataTransfer })
    expect(viewport.classList.contains('is-drag-over')).toBe(false)
    fireEvent.drop(viewport, { dataTransfer: fileDataTransfer, clientX: 50, clientY: 60 })
    expect(onImportFiles).not.toHaveBeenCalled()

    const blockDataTransfer = {
      types: ['application/x-khoja-block-id'],
      files: [],
      getData: (mime: string) => (mime === 'application/x-khoja-block-id' ? 'block-1' : ''),
    }
    fireEvent.drop(viewport, { dataTransfer: blockDataTransfer, clientX: 50, clientY: 60 })
    expect(onPlaceBlockAt).not.toHaveBeenCalled()
  })

  it('accepts file drops on the canvas for editors', () => {
    const { viewport, onImportFiles } = renderCanvas('editor')

    const file = new File(['hello'], 'note.txt', { type: 'text/plain' })
    const fileDataTransfer = {
      types: ['Files'],
      files: [file],
      getData: () => '',
    }

    fireEvent.dragEnter(viewport, { dataTransfer: fileDataTransfer })
    expect(viewport.classList.contains('is-drag-over')).toBe(true)
    fireEvent.drop(viewport, { dataTransfer: fileDataTransfer, clientX: 50, clientY: 60 })
    expect(onImportFiles).toHaveBeenCalledTimes(1)
  })
})
