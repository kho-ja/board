// Run offline with the same database and file root as the app. Dry run by default.
import { createHash } from 'node:crypto'
import { readdir, stat, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before checking file references.')
const root = process.env.BOARD_FILE_DIR || join(homedir(), '.kho-ja', 'files')
const apply = process.argv.includes('--apply')
const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
const client = new Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  const { rows } = await client.query(
    "SELECT board_id, data->>'storageKey' AS key FROM blocks WHERE kind='file' AND data ? 'storageKey'",
  )
  const live = new Set(rows.map(({ board_id, key }) =>
    createHash('sha256').update(board_id).digest('hex') + '/' + key))
  let count = 0
  const folders = await readdir(root, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  for (const folder of folders) {
    if (!folder.isDirectory() || !/^[a-f0-9]{64}$/.test(folder.name)) continue
    const dir = join(root, folder.name)
    for (const file of await readdir(dir, { withFileTypes: true })) {
      if (!file.isFile() || !/^[a-f0-9]{64}(\.tmp)?$/.test(file.name)) continue
      if (live.has(folder.name + '/' + file.name)) continue
      const path = join(dir, file.name)
      if ((await stat(path)).mtimeMs >= cutoff) continue
      console.log(apply ? 'Deleting' : 'Would delete', path)
      if (apply) await unlink(path)
      count++
    }
  }
  console.log(count, apply ? 'files deleted' : 'eligible files (dry run)')
} finally {
  await client.end()
}
