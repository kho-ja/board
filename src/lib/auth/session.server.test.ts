// @vitest-environment node
import { getCookie } from '@tanstack/react-start/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { insertValuesMock, deleteWhereMock, setCookieMock } = vi.hoisted(() => ({
  insertValuesMock: vi.fn().mockResolvedValue(undefined),
  deleteWhereMock: vi.fn().mockResolvedValue(undefined),
  setCookieMock: vi.fn(),
}))

vi.mock('#/db/client', () => ({
  db: {
    transaction: (run: (tx: object) => Promise<void>) => run({
      insert: () => ({ values: insertValuesMock }),
      delete: () => ({ where: deleteWhereMock }),
    }),
    insert: vi.fn(() => ({ values: insertValuesMock })),
    delete: vi.fn(() => ({ where: deleteWhereMock })),
  },
}))

vi.mock('@tanstack/react-start/server', () => ({
  getCookie: vi.fn(),
  setCookie: setCookieMock,
}))

import {
  DEV_SESSION_COOKIE,
  PROD_SESSION_COOKIE,
  cookieOptions,
  createSession,
  getSessionCookieName,
  hashToken,
} from './session.server'

describe('session cookie security', () => {
  describe('getSessionCookieName', () => {
    it('uses __Host- prefix in production to bind cookie to host', () => {
      expect(getSessionCookieName('production')).toBe(PROD_SESSION_COOKIE)
      expect(PROD_SESSION_COOKIE).toBe('__Host-kj_session')
    })

    it('uses standard name in development so plain HTTP works', () => {
      expect(getSessionCookieName('development')).toBe(DEV_SESSION_COOKIE)
      expect(DEV_SESSION_COOKIE).toBe('kj_session')
    })

    it('defaults to development when environment is unspecified', () => {
      expect(getSessionCookieName(undefined)).toBe(DEV_SESSION_COOKIE)
    })
  })

  describe('cookieOptions', () => {
    it('configures secure: true and sameSite: lax in production', () => {
      const opts = cookieOptions('production')
      expect(opts).toEqual({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: true,
      })
    })

    it('configures secure: false and sameSite: lax in development over HTTP', () => {
      const opts = cookieOptions('development')
      expect(opts).toEqual({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: false,
      })
    })

    it('always enforces httpOnly and path "/" for __Host- compatibility', () => {
      const prodOpts = cookieOptions('production')
      const devOpts = cookieOptions('development')
      expect(prodOpts.httpOnly).toBe(true)
      expect(prodOpts.path).toBe('/')
      expect(devOpts.httpOnly).toBe(true)
      expect(devOpts.path).toBe('/')
    })
  })

  describe('hashToken', () => {
    it('computes sha256 hex hash of session token', () => {
      const token = 'test-token-12345'
      const hash1 = hashToken(token)
      const hash2 = hashToken(token)
      expect(hash1).toHaveLength(64)
      expect(hash1).toBe(hash2)
    })
  })
})

describe('createSession opportunistic pruning', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    insertValuesMock.mockReset().mockResolvedValue(undefined)
    deleteWhereMock.mockReset().mockResolvedValue(undefined)
    setCookieMock.mockReset()
  })

  it('prunes expired sessions when the opportunistic roll hits (~1%)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.005)

    await createSession('user-1')
    // Flush microtasks for fire-and-forget pruning
    await Promise.resolve()

    expect(insertValuesMock).toHaveBeenCalledTimes(1)
    expect(setCookieMock).toHaveBeenCalledTimes(1)
    expect(deleteWhereMock).toHaveBeenCalledTimes(1)
  })

  it('revokes the prior session before issuing a new cookie', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    vi.mocked(getCookie).mockReturnValueOnce('old-session')
    await createSession('user-1')
    expect(deleteWhereMock).toHaveBeenCalledBefore(insertValuesMock)
    expect(insertValuesMock).toHaveBeenCalledBefore(setCookieMock)
    expect(setCookieMock.mock.calls[0][1]).not.toBe('old-session')
  })

  it('skips pruning when the opportunistic roll misses', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)

    await createSession('user-1')
    await Promise.resolve()

    expect(insertValuesMock).toHaveBeenCalledTimes(1)
    expect(setCookieMock).toHaveBeenCalledTimes(1)
    expect(deleteWhereMock).not.toHaveBeenCalled()
  })

  it('does not block session creation while pruning is pending', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    let resolvePrune: (() => void) | undefined
    deleteWhereMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolvePrune = resolve
        }),
    )

    await expect(createSession('user-1')).resolves.toBeUndefined()
    await Promise.resolve()
    expect(deleteWhereMock).toHaveBeenCalledTimes(1)

    resolvePrune?.()
  })

  it('does not fail session creation when opportunistic pruning rejects', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {})
    const pruneError = new Error('db connection dropped')
    deleteWhereMock.mockRejectedValueOnce(pruneError)

    await expect(createSession('user-1')).resolves.toBeUndefined()
    // Flush microtask chain (.then -> prune -> .catch)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(insertValuesMock).toHaveBeenCalledTimes(1)
    expect(setCookieMock).toHaveBeenCalledTimes(1)
    expect(deleteWhereMock).toHaveBeenCalledTimes(1)
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[session] opportunistic prune failed:',
      pruneError,
    )
  })
})
