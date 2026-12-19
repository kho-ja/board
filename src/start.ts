import { createMiddleware, createStart } from '@tanstack/react-start'

function parseOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const { origin } = new URL(raw)
    return origin === 'null' ? null : origin
  } catch {
    return null
  }
}

/**
 * Global Origin CSRF protection middleware.
 *
 * Allows safe read-only methods (GET, HEAD) through without an Origin header,
 * and validates the full Origin (scheme + host + port) on all non-GET/HEAD
 * requests against `process.env.APP_ORIGIN` (falling back to the request's own
 * URL origin when `APP_ORIGIN` is unset outside production; failing closed with
 * 403 in production if `APP_ORIGIN` is unset or unparseable).
 */
export const originCsrfMiddleware = createMiddleware().server(
  async ({ next, request }) => {
    const method = request.method.toUpperCase()
    if (method === 'GET' || method === 'HEAD') {
      return next()
    }

    const configuredOrigin = process.env.APP_ORIGIN?.trim()
    const expectedOrigin = configuredOrigin
      ? parseOrigin(configuredOrigin)
      : process.env.NODE_ENV !== 'production'
        ? parseOrigin(request.url)
        : null
    const requestOrigin = parseOrigin(request.headers.get('origin'))

    if (!expectedOrigin || !requestOrigin || requestOrigin !== expectedOrigin) {
      return new Response('Forbidden', { status: 403 })
    }

    return next()
  },
)

export const startInstance = createStart(() => ({
  requestMiddleware: [originCsrfMiddleware],
}))
