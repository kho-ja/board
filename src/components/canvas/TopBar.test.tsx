import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { BoardAccessProvider } from '#/components/boards/BoardAccessProvider'
import { TopBar } from '#/components/canvas/TopBar'
import type { BoardRole } from '#/lib/boards/roles'

vi.mock('#/lib/boards/boards.functions', () => ({
  listBoardsFn: vi.fn().mockResolvedValue([]),
}))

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
