import { useEffect, useEffectEvent } from 'react'
import { handleBoardKeyDown, handleBoardPaste, type BoardShortcutHandlers } from '#/components/canvas/boardShortcuts'

export function useBoardKeyboard(handlers: BoardShortcutHandlers) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => handleBoardKeyDown(event, handlers))
  const onKeyUp = useEffectEvent((event: KeyboardEvent) => {
    if (event.code === 'Space') handlers.setSpaceHeld(false)
  })
  const onPaste = useEffectEvent((event: ClipboardEvent) => handleBoardPaste(event, handlers))

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('paste', onPaste)
    }
  }, [])
}
