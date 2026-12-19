import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ShareDialog } from '#/components/boards/ShareDialog'

const listBoardMembersMock = vi.fn()
const shareBoardMock = vi.fn()
const setMemberRoleMock = vi.fn()
const removeMemberMock = vi.fn()

vi.mock('#/lib/boards/boards.functions', () => ({
  listBoardMembersFn: (...args: unknown[]) => listBoardMembersMock(...args),
  shareBoardFn: (...args: unknown[]) => shareBoardMock(...args),
  setMemberRoleFn: (...args: unknown[]) => setMemberRoleMock(...args),
  removeMemberFn: (...args: unknown[]) => removeMemberMock(...args),
}))

function renderShareDialog(props: {
  boardId: string | null
  onClose?: () => void
  onChanged?: () => void
}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <ShareDialog
        boardId={props.boardId}
        onClose={props.onClose ?? vi.fn()}
        onChanged={props.onChanged ?? vi.fn()}
      />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  listBoardMembersMock.mockReset()
  shareBoardMock.mockReset()
  setMemberRoleMock.mockReset()
  removeMemberMock.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('ShareDialog', () => {
  it('keeps the dialog open and shows a role="alert" error when removing a member fails', async () => {
    const onClose = vi.fn()
    listBoardMembersMock.mockResolvedValue([
      {
        userId: 'u-owner',
        email: 'alice@example.com',
        name: 'Alice',
        role: 'owner',
      },
    ])
    removeMemberMock.mockRejectedValue(
      new Error('A board must keep at least one owner.'),
    )

    renderShareDialog({ boardId: 'board-1', onClose })

    expect(await screen.findByText('Alice')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(
        'A board must keep at least one owner.',
      )
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByText('Share this board')).toBeDefined()
  })

  it('refreshes the member list in place without closing the dialog when removal succeeds', async () => {
    const onClose = vi.fn()
    const onChanged = vi.fn()
    const alice = {
      userId: 'u-owner',
      email: 'alice@example.com',
      name: 'Alice',
      role: 'owner' as const,
    }
    const bob = {
      userId: 'u-editor',
      email: 'bob@example.com',
      name: 'Bob',
      role: 'editor' as const,
    }

    listBoardMembersMock
      .mockResolvedValueOnce([alice, bob])
      .mockResolvedValueOnce([alice])
    removeMemberMock.mockResolvedValue({ ok: true })

    renderShareDialog({ boardId: 'board-1', onClose, onChanged })

    expect(await screen.findByText('Bob')).toBeDefined()

    const removeButtons = screen.getAllByRole('button', { name: 'Remove' })
    fireEvent.click(removeButtons[1])

    await waitFor(() => {
      expect(screen.queryByText('Bob')).toBeNull()
    })
    expect(removeMemberMock).toHaveBeenCalledWith({
      data: { boardId: 'board-1', userId: 'u-editor' },
    })
    expect(screen.getByText('Alice')).toBeDefined()
    expect(screen.getByText('Share this board')).toBeDefined()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(onChanged).toHaveBeenCalledTimes(1)
  })
})
