import { expect, it, vi } from 'vitest'
import { getBoardMembership } from '#/lib/auth/guards.server'
import { disconnect } from './rooms.server'
import { subscribe } from './events.server'

vi.mock('#/lib/auth/session.server', () => ({
  getSessionUser: async () => ({ id: 'member', name: 'Peer' }),
  currentSessionId: () => 'session',
}))
vi.mock('#/lib/auth/guards.server', () => ({ getBoardMembership: vi.fn() }))

const request = () => new Request('http://localhost/api/events?board=test')

it('does not join if access changes during the membership check', async () => {
  vi.mocked(getBoardMembership).mockImplementationOnce(async () => {
    disconnect('test', 'member')
    return { boardId: 'test', userId: 'member', role: 'editor' }
  })
  const response = await subscribe(request())
  expect(response.status).toBe(503)
})

it('distinguishes lost membership from a retryable database failure', async () => {
  vi.mocked(getBoardMembership).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
  const response = await subscribe(request())
  expect(await response.text()).toContain('"kind":"denied"')
  await expect(subscribe(request())).rejects.toThrow('offline')
})
