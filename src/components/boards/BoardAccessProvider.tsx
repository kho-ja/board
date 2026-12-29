import { createContext, useContext, useMemo } from 'react'

import {
  canAdministerBoard,
  canEditBoard,
  type BoardRole,
} from '#/lib/boards/roles'

/**
 * The signed-in user's permissions on the board currently open.
 *
 * Provided by the board route so that deeply nested canvas components can ask
 * "may I change anything?" without every layer threading a prop through.
 * The server enforces the same rule independently — this only shapes the UI.
 */
interface BoardAccess {
  boardId?: string
  role: BoardRole
  canEdit: boolean
  canAdminister: boolean
}

const BoardAccessContext = createContext<BoardAccess>({
  role: 'owner',
  canEdit: true,
  canAdminister: true,
})

export function BoardAccessProvider({
  role,
  boardId,
  children,
}: {
  role: BoardRole
  boardId?: string
  children: React.ReactNode
}) {
  const value = useMemo<BoardAccess>(
    () => ({
      role,
      boardId,
      canEdit: canEditBoard(role),
      canAdminister: canAdministerBoard(role),
    }),
    [role, boardId],
  )
  return (
    <BoardAccessContext.Provider value={value}>
      {children}
    </BoardAccessContext.Provider>
  )
}

export function useBoardAccess(): BoardAccess {
  return useContext(BoardAccessContext)
}
