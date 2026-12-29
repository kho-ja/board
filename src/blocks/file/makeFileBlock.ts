import type { FileBlockData } from '#/types'

/** Build the metadata shared by stored files and legacy imports. */
export function makeFileBlock(file: Pick<File, 'name' | 'size' | 'type'>): {
  kind: 'file'
  data: FileBlockData
} {
  return {
    kind: 'file',
    data: {
      kind: 'file',
      name: file.name,
      size: file.size,
      mimeType: file.type,
    },
  }
}