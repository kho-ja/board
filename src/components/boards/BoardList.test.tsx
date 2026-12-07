import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'

import { BoardList, type BoardListItem } from '#/components/boards/BoardList'
import { MAX_BOARD_NAME_LENGTH } from '#/lib/boards/boards.functions'

afterEach(cleanup)

const board = (overrides: Partial<BoardListItem> = {}): BoardListItem => ({
  id: 'b1',
  name: 'Roadmap',
  role: 'owner',
  ownerEmail: 'me@example.com',
  ...overrides,
})

/** BoardList renders router <Link>s, so it needs a router context to mount. */
const renderList = async (props: {
  fetching?: boolean
  boards?: BoardListItem[]
  onShare?: (boardId: string) => void
  onRename?: (boardId: string, name: string) => Promise<void> | void
  onDelete?: (boardId: string) => Promise<void> | void
}) => {
  const rootRoute = createRootRoute({
    component: () => (
      <BoardList
        fetching={props.fetching ?? false}
        boards={props.boards ?? []}
        onShare={props.onShare ?? (() => {})}
        onRename={props.onRename ?? (() => {})}
        onDelete={props.onDelete ?? (() => {})}
      />
    ),
  })
  const boardRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/boards/$boardId',
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([boardRoute]),
    history: createMemoryHistory({ initialEntries: ['/boards'] }),
  })
  await router.load()

  return render(<RouterProvider router={router} />)
}

/**
 * The list is driven straight off the boards query, so a refetch (create,
 * delete, share) briefly re-enters the fetching state. The contract: an
 * active fetch shows skeleton cards, never the previous list — stale data
 * masquerading as current is the bug this guards against.
 */
describe('BoardList', () => {
  it('shows skeleton cards instead of stale boards while fetching', async () => {
    const { container } = await renderList({
      fetching: true,
      boards: [board()],
    })

    expect(container.querySelectorAll('ul > li')).toHaveLength(3)
    expect(
      container.querySelectorAll('[data-slot="skeleton"]').length,
    ).toBeGreaterThan(0)
    expect(screen.queryByText('Roadmap')).toBeNull()
  })

  it('shows the empty state when not fetching and no boards exist', async () => {
    await renderList({ fetching: false, boards: [] })

    expect(screen.getByText('No boards yet')).toBeDefined()
  })

  it('shows each board with its role when data is present', async () => {
    await renderList({
      fetching: false,
      boards: [
        board({ id: 'b1', name: 'Roadmap', role: 'owner' }),
        board({
          id: 'b2',
          name: 'Archive',
          role: 'viewer',
          ownerEmail: null,
        }),
      ],
    })

    expect(screen.getByText('Roadmap')).toBeDefined()
    expect(screen.getByText('Archive')).toBeDefined()
    expect(screen.getByText('Owner')).toBeDefined()
    expect(screen.getByText('View only')).toBeDefined()
    expect(screen.getByText('Owner me@example.com')).toBeDefined()
    expect(screen.getByText('Shared board')).toBeDefined()
  })

  it('shows the Share button only for boards the user owns', async () => {
    const onShare = vi.fn()
    await renderList({
      fetching: false,
      boards: [
        board({ id: 'b-owner', name: 'Owned', role: 'owner' }),
        board({ id: 'b-editor', name: 'Editable', role: 'editor' }),
        board({ id: 'b-viewer', name: 'ReadOnly', role: 'viewer' }),
      ],
      onShare,
    })

    const shareButtons = screen.getAllByRole('button', { name: 'Share' })
    expect(shareButtons).toHaveLength(1)

    fireEvent.click(shareButtons[0])
    expect(onShare).toHaveBeenCalledWith('b-owner')
  })

  it('shows Rename and Delete controls only for boards the user owns', async () => {
    await renderList({
      fetching: false,
      boards: [
        board({ id: 'b-owner', name: 'Owned', role: 'owner' }),
        board({ id: 'b-editor', name: 'Editable', role: 'editor' }),
        board({ id: 'b-viewer', name: 'ReadOnly', role: 'viewer' }),
      ],
    })

    expect(screen.getAllByRole('button', { name: 'Rename' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1)
  })

  it('renames a board inline, enforces the 64-character cap, and submits the capped name', async () => {
    const onRename = vi.fn().mockResolvedValue(undefined)
    await renderList({
      fetching: false,
      boards: [board({ id: 'b1', name: 'Roadmap', role: 'owner' })],
      onRename,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))

    const input = screen.getByRole('textbox', {
      name: 'Board name',
    }) as HTMLInputElement
    expect(input.value).toBe('Roadmap')
    expect(input.maxLength).toBe(MAX_BOARD_NAME_LENGTH)

    const overlong = 'A'.repeat(MAX_BOARD_NAME_LENGTH + 20)
    fireEvent.change(input, { target: { value: overlong } })
    expect(input.value).toHaveLength(MAX_BOARD_NAME_LENGTH)

    fireEvent.submit(input.closest('form')!)

    await waitFor(() => {
      expect(onRename).toHaveBeenCalledWith(
        'b1',
        'A'.repeat(MAX_BOARD_NAME_LENGTH),
      )
    })
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: 'Board name' })).toBeNull()
    })
  })

  it('keeps the inline rename input open and shows an alert when renaming fails', async () => {
    const onRename = vi
      .fn()
      .mockRejectedValue(new Error('Could not rename board.'))
    await renderList({
      fetching: false,
      boards: [board({ id: 'b1', name: 'Roadmap', role: 'owner' })],
      onRename,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))

    const input = screen.getByRole('textbox', { name: 'Board name' })
    fireEvent.change(input, { target: { value: 'New Roadmap' } })
    fireEvent.submit(input.closest('form')!)

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not rename board.',
    )
    expect(screen.getByRole('textbox', { name: 'Board name' })).toBeDefined()
  })

  it('cancels inline renaming without submitting when Cancel is clicked', async () => {
    const onRename = vi.fn()
    await renderList({
      fetching: false,
      boards: [board({ id: 'b1', name: 'Roadmap', role: 'owner' })],
      onRename,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Board name' }), {
      target: { value: 'Draft name' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('textbox', { name: 'Board name' })).toBeNull()
    expect(onRename).not.toHaveBeenCalled()
  })

  it('opens an AlertDialog instead of window.confirm before deleting a board', async () => {
    const confirmSpy = vi
      .spyOn(window, 'confirm')
      .mockImplementation(() => true)
    const onDelete = vi.fn().mockResolvedValue(undefined)

    try {
      await renderList({
        fetching: false,
        boards: [board({ id: 'b1', name: 'Roadmap', role: 'owner' })],
        onDelete,
      })

      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

      expect(confirmSpy).not.toHaveBeenCalled()
      expect(onDelete).not.toHaveBeenCalled()

      const dialog = await screen.findByRole('alertdialog')
      expect(dialog.textContent).toContain('Roadmap')

      fireEvent.click(screen.getByRole('button', { name: 'Delete board' }))

      await waitFor(() => {
        expect(onDelete).toHaveBeenCalledWith('b1')
      })
      await waitFor(() => {
        expect(screen.queryByRole('alertdialog')).toBeNull()
      })
    } finally {
      confirmSpy.mockRestore()
    }
  })

  it('cancels deletion without calling onDelete when Cancel is clicked in the AlertDialog', async () => {
    const onDelete = vi.fn()
    await renderList({
      fetching: false,
      boards: [board({ id: 'b1', name: 'Roadmap', role: 'owner' })],
      onDelete,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByRole('alertdialog')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })
    expect(onDelete).not.toHaveBeenCalled()
  })
})
