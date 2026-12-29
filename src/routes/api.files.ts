import { createFileRoute } from '@tanstack/react-router'
import { handleFile } from '../lib/files/transfer.server'

export const Route = createFileRoute('/api/files')({
  server: {
    handlers: {
      PUT: ({ request }) => handleFile(request),
      GET: ({ request }) => handleFile(request),
    },
  },
})
