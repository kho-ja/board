import type { FileGroupBlockData, FileView } from '#/types'

/**
 * M17 — the block-view registry. A view is a purely presentational projection:
 * it decides which parts of a block's existing data are rendered, never what
 * the data is. Files persist data.view and groups persist data.currentView.
 */
export interface BlockViewDef {
  id: string
  label: string
}

export const FILE_VIEWS: readonly BlockViewDef[] = [
  { id: 'card', label: 'Card' },
  { id: 'content', label: 'Content' },
  { id: 'meta', label: 'Meta' },
]

export const FILE_DEFAULT_VIEW: FileView = 'card'

const GROUP_VIEWS = [
  { id: 'card', label: 'Card' },
  { id: 'list', label: 'List' },
] as const satisfies readonly { id: FileGroupBlockData['currentView']; label: string }[]

export function isGroupView(id: string): id is FileGroupBlockData['currentView'] {
  return GROUP_VIEWS.some((view) => view.id === id)
}

const KIND_VIEWS: Readonly<Record<string, readonly BlockViewDef[]>> = {
  file: FILE_VIEWS,
  'file-group': GROUP_VIEWS,
}

/** The switchable views a block kind offers (empty = no view menu yet). */
export function viewsForKind(kind: string): readonly BlockViewDef[] {
  return KIND_VIEWS[kind] ?? []
}

/** Strip an invalid stored view down to the kind's default. */
export function resolveView(
  kind: string,
  stored: string | null | undefined,
): string | undefined {
  const defs = viewsForKind(kind)
  if (!defs.length) return undefined
  return defs.some((v) => v.id === stored) ? stored ?? undefined : undefined
}