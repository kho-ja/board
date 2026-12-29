import { createFileRoute } from '@tanstack/react-router'
import { publish, subscribe } from '#/lib/collaboration/events.server'

export const Route = createFileRoute('/api/events')({
  server: {
    handlers: {
      GET: ({ request }) => subscribe(request),
      POST: ({ request }) => publish(request),
    },
  },
})
