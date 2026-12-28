import { getRequestIP } from '@tanstack/react-start/server'

const minutes = 15
const windowMs = minutes * 60_000
export const throttled = {
  ok: false,
  error: `Too many attempts. Try again in ${minutes} minutes.`,
}
const capacity = 10_000

// Per-process sliding windows. Ignore untrusted forwarding headers.
export function createAuthLimiter() {
  const attempts = new Map<string, number[]>()
  function consume(key: string, limit: number, now: number) {
    const recent = (attempts.get(key) ?? []).filter(time => time > now - windowMs)
    if (recent.length >= limit) return false
    if (!attempts.has(key) && attempts.size >= capacity) {
      for (const [id, times] of attempts) {
        if (times[times.length - 1] <= now - windowMs) attempts.delete(id)
      }
      if (attempts.size >= capacity) return false
    }
    attempts.set(key, [...recent, now])
    return true
  }
  return (action: 'login' | 'register', email: string, ip?: string, now = Date.now()) => {
    if (ip && !consume(action + ':ip:' + ip, 60, now)) return false
    return consume(action + ':email:' + email.trim().toLowerCase(), 10, now)
  }
}

const allow = createAuthLimiter()

export function allowAuthAttempt(action: 'login' | 'register', email: string) {
  return allow(action, email, getRequestIP())
}
