import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const fileRoot = () => process.env.BOARD_FILE_DIR || join(homedir(), '.kho-ja', 'files')
export const boardFolder = (board: string) => createHash('sha256').update(board).digest('hex')
