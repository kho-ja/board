export const maxBytes = 25 * 1024 * 1024

export function previewKind(type?: string) {
  if (type === 'application/pdf') return 'pdf'
  if (type && ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type)) return 'image'
  return null
}
