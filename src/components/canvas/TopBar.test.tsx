import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { BoardAccessProvider } from '#/components/boards/BoardAccessProvider'
import { TopBar } from '#/components/canvas/TopBar'
import {
  MAX_BOARD_NAME_LENGTH,
  listBoardsFn,
  renameBoardFn,
} from '#/lib/boards/boards.functions'
import type { BoardRole } from '#/lib/boards/roles'

vi.mock('#/lib/boards/boards.functions', () => ({
  MAX_BOARD_NAME_LENGTH: 64,
  listBoardsFn: vi.fn(),
  renameBoardFn: vi.fn(),
}))

const mockedListBoards = vi.mocked(listBoardsFn)
const mockedRenameBoard = vi.mocked(renameBoardFn)

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  })
})

beforeEach(() => {
  mockedListBoards.mockReset()
  mockedListBoards.mockResolvedValue([
    {
      id: 'board-1',
      name: 'Roadmap',
      role: 'owner',
      ownerId: 'user-1',
      ownerEmail: 'owner@example.com',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ])
  mockedRenameBoard.mockReset()
  mockedRenameBoard.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
})

async function renderTopBar({
  role,
  boardId = 'board-1',
  onShare = vi.fn(),
}: {
  role: BoardRole
  boardId?: string
  onShare?: () => void
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <BoardAccessProvider role={role}>
          <TopBar
            boardId={boardId}
            canEdit={role !== 'viewer'}
            onShare={onShare}
          />
        </BoardAccessProvider>
      </QueryClientProvider>
    ),
  })
  const boardRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/boards/$boardId',
    component: () => null,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([boardRoute]),
    history: createMemoryHistory({ initialEntries: [`/boards/${boardId}`] }),
  })
  await router.load()

  return { ...render(<RouterProvider router={router} />), onShare }
}

describe('TopBar Share access', () => {
  it('shows the Share button for board owners and invokes onShare when clicked', async () => {
    const onShare = vi.fn()
    await renderTopBar({ role: 'owner', onShare })

    const shareButton = screen.getByRole('button', { name: 'Share' })
    fireEvent.click(shareButton)

    expect(onShare).toHaveBeenCalledTimes(1)
  })

  it.each<BoardRole>(['editor', 'viewer'])(
    'hides the Share button for %s role',
    async (role) => {
      await renderTopBar({ role })

      expect(screen.queryByRole('button', { name: 'Share' })).toBeNull()
    },
  )
})

describe('TopBar inline board rename', () => {
  it('lets owners rename the active board inline with a 64-char cap and refreshes boards', async () => {
    await renderTopBar({ role: 'owner', boardId: 'board-1' })

    await screen.findByText('Roadmap')

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))

    const input = screen.getByRole('textbox', {
      name: 'Board name',
    }) as HTMLInputElement
    expect(input.value).toBe('Roadmap')
    expect(input.maxLength).toBe(MAX_BOARD_NAME_LENGTH)

    const overlong = 'B'.repeat(MAX_BOARD_NAME_LENGTH + 15)
    fireEvent.change(input, { target: { value: overlong } })
    expect(input.value).toHaveLength(MAX_BOARD_NAME_LENGTH)

    const expectedName = 'B'.repeat(MAX_BOARD_NAME_LENGTH)
    mockedListBoards.mockResolvedValueOnce([
      {
        id: 'board-1',
        name: expectedName,
        role: 'owner',
        ownerId: 'user-1',
        ownerEmail: 'owner@example.com',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])

    fireEvent.submit(input.closest('form')!)

    await waitFor(() => {
      expect(mockedRenameBoard).toHaveBeenCalledWith({
        data: { boardId: 'board-1', name: expectedName },
      })
    })
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: 'Board name' })).toBeNull()
    })
    await screen.findByText(expectedName)
  })

  it('surfaces an alert and stays in edit mode when active board rename fails', async () => {
    mockedRenameBoard.mockRejectedValueOnce(new Error('Rename failed'))
    await renderTopBar({ role: 'owner', boardId: 'board-1' })

    await screen.findByText('Roadmap')

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    const input = screen.getByRole('textbox', { name: 'Board name' })
    fireEvent.change(input, { target: { value: 'Updated' } })
    fireEvent.submit(input.closest('form')!)

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Rename failed',
    )
    expect(screen.getByRole('textbox', { name: 'Board name' })).toBeDefined()
  })

  it.each<BoardRole>(['editor', 'viewer'])(
    'hides inline rename controls for %s role',
    async (role) => {
      await renderTopBar({ role, boardId: 'board-1' })

      expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull()
    },
  )
})
