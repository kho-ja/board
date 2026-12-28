import { expect, it } from 'vitest'
import { createAuthLimiter } from './rate-limit.server'

it('limits normalized accounts across IPs and resets after the window', () => {
  const allow = createAuthLimiter()
  for (let n = 0; n < 10; n++) expect(allow('login', 'A@B.test', String(n), 0)).toBe(true)
  expect(allow('login', ' a@b.test ', 'other', 1)).toBe(false)
  expect(allow('register', 'a@b.test', 'other', 1)).toBe(true)
  expect(allow('login', 'a@b.test', 'other', 900_000)).toBe(true)
})

it('limits registrations from one address across different accounts', () => {
  const allow = createAuthLimiter()
  for (let n = 0; n < 60; n++) expect(allow('register', String(n), 'ip', 0)).toBe(true)
  expect(allow('register', 'new', 'ip', 1)).toBe(false)
})
