// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

import { originCsrfMiddleware, startInstance } from './start'

type MiddlewareServerFn = NonNullable<
  typeof originCsrfMiddleware.options.server
>

async function runMiddleware(request: Request) {
  const okResponse = new Response('ok', { status: 200 })
  const next = vi.fn(async () => ({
    request,
    pathname: new URL(request.url).pathname,
    context: {},
    response: okResponse,
  }))

  const serverFn = originCsrfMiddleware.options.server as MiddlewareServerFn
  const result = await serverFn({
    request,
    pathname: new URL(request.url).pathname,
    context: undefined,
    handlerType: 'serverFn',
    next: next as Parameters<MiddlewareServerFn>[0]['next'],
  })

  const response = result instanceof Response ? result : result.response
  return { response, next }
}

describe('originCsrfMiddleware', () => {
  const originalAppOrigin = process.env.APP_ORIGIN
  const originalNodeEnv = process.env.NODE_ENV

  afterEach(() => {
    if (originalAppOrigin === undefined) {
      delete process.env.APP_ORIGIN
    } else {
      process.env.APP_ORIGIN = originalAppOrigin
    }

    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV
    } else {
      process.env.NODE_ENV = originalNodeEnv
    }
  })

  it('allows GET requests without an Origin header', async () => {
    const request = new Request('https://board.example.com/api/health', {
      method: 'GET',
    })

    const { response, next } = await runMiddleware(request)

    expect(next).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(200)
  })

  it('allows HEAD requests without an Origin header', async () => {
    const request = new Request('https://board.example.com/api/health', {
      method: 'HEAD',
    })

    const { response, next } = await runMiddleware(request)

    expect(next).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(200)
  })

  it('allows POST requests whose Origin matches APP_ORIGIN', async () => {
    process.env.APP_ORIGIN = 'https://board.example.com'
    const request = new Request('http://127.0.0.1:3000/_serverFn/login', {
      method: 'POST',
      headers: { Origin: 'https://board.example.com' },
    })

    const { response, next } = await runMiddleware(request)

    expect(next).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(200)
  })

  it('rejects POST requests with a mismatched cross-origin Origin with 403', async () => {
    process.env.APP_ORIGIN = 'https://board.example.com'
    const request = new Request('https://board.example.com/_serverFn/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
    })

    const { response, next } = await runMiddleware(request)

    expect(next).not.toHaveBeenCalled()
    expect(response.status).toBe(403)
  })

  it('compares full origin including scheme and port', async () => {
    process.env.APP_ORIGIN = 'https://board.example.com'

    const wrongScheme = new Request('https://board.example.com/_serverFn/save', {
      method: 'POST',
      headers: { Origin: 'http://board.example.com' },
    })
    const wrongPort = new Request('https://board.example.com/_serverFn/save', {
      method: 'POST',
      headers: { Origin: 'https://board.example.com:8443' },
    })

    const schemeResult = await runMiddleware(wrongScheme)
    const portResult = await runMiddleware(wrongPort)

    expect(schemeResult.next).not.toHaveBeenCalled()
    expect(schemeResult.response.status).toBe(403)
    expect(portResult.next).not.toHaveBeenCalled()
    expect(portResult.response.status).toBe(403)
  })

  it('rejects non-GET/HEAD requests missing the Origin header with 403', async () => {
    process.env.APP_ORIGIN = 'https://board.example.com'

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const request = new Request('https://board.example.com/api/chat', {
        method,
      })
      const { response, next } = await runMiddleware(request)
      expect(next).not.toHaveBeenCalled()
      expect(response.status).toBe(403)
    }
  })

  it('rejects malformed or null Origin headers with 403', async () => {
    process.env.APP_ORIGIN = 'https://board.example.com'

    for (const badOrigin of ['null', 'not-a-valid-url', '']) {
      const request = new Request('https://board.example.com/api/chat', {
        method: 'POST',
        headers: { Origin: badOrigin },
      })
      const { response, next } = await runMiddleware(request)
      expect(next).not.toHaveBeenCalled()
      expect(response.status).toBe(403)
    }
  })

  it('falls back to the request origin when APP_ORIGIN is unset in local development', async () => {
    delete process.env.APP_ORIGIN
    process.env.NODE_ENV = 'development'

    const sameOrigin = new Request('http://localhost:3000/_serverFn/save', {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000' },
    })
    const crossOrigin = new Request('http://localhost:3000/_serverFn/save', {
      method: 'POST',
      headers: { Origin: 'http://evil.localhost:3000' },
    })

    const allowed = await runMiddleware(sameOrigin)
    const blocked = await runMiddleware(crossOrigin)

    expect(allowed.next).toHaveBeenCalledTimes(1)
    expect(allowed.response.status).toBe(200)
    expect(blocked.next).not.toHaveBeenCalled()
    expect(blocked.response.status).toBe(403)
  })

  it('fails closed with 403 in production when APP_ORIGIN is unset', async () => {
    delete process.env.APP_ORIGIN
    process.env.NODE_ENV = 'production'

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const request = new Request('https://board.example.com/_serverFn/save', {
        method,
        headers: { Origin: 'https://board.example.com' },
      })

      const { response, next } = await runMiddleware(request)

      expect(next).not.toHaveBeenCalled()
      expect(response.status).toBe(403)
    }
  })

  it('allows matching Origin and rejects mismatching Origin in production when APP_ORIGIN is set', async () => {
    process.env.NODE_ENV = 'production'
    process.env.APP_ORIGIN = 'https://board.example.com'

    const matching = new Request('http://127.0.0.1:3000/_serverFn/save', {
      method: 'POST',
      headers: { Origin: 'https://board.example.com' },
    })
    const mismatching = new Request('http://127.0.0.1:3000/_serverFn/save', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
    })

    const allowed = await runMiddleware(matching)
    const blocked = await runMiddleware(mismatching)

    expect(allowed.next).toHaveBeenCalledTimes(1)
    expect(allowed.response.status).toBe(200)
    expect(blocked.next).not.toHaveBeenCalled()
    expect(blocked.response.status).toBe(403)
  })

  it('fails closed with 403 when APP_ORIGIN is malformed', async () => {
    process.env.APP_ORIGIN = 'not-a-url'
    const request = new Request('https://board.example.com/_serverFn/save', {
      method: 'POST',
      headers: { Origin: 'https://board.example.com' },
    })

    const { response, next } = await runMiddleware(request)

    expect(next).not.toHaveBeenCalled()
    expect(response.status).toBe(403)
  })

  it('is registered as global requestMiddleware on startInstance', async () => {
    const options = await startInstance.getOptions()
    expect(options.requestMiddleware).toContain(originCsrfMiddleware)
  })
})
