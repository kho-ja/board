import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const KEY_32 = Buffer.alloc(32, 0x5a).toString('base64')
const ORIGINAL_NODE_ENV = process.env.NODE_ENV
const ORIGINAL_KEY = process.env.AI_ENCRYPTION_KEY

async function loadEncryption() {
  const { decryptApiKey, encryptApiKey } = await import('./encryption')
  return { encryptApiKey, decryptApiKey }
}

afterEach(() => {
  if (ORIGINAL_NODE_ENV === undefined) {
    delete process.env.NODE_ENV
  } else {
    process.env.NODE_ENV = ORIGINAL_NODE_ENV
  }
  if (ORIGINAL_KEY === undefined) {
    delete process.env.AI_ENCRYPTION_KEY
  } else {
    process.env.AI_ENCRYPTION_KEY = ORIGINAL_KEY
  }
  vi.restoreAllMocks()
})

describe('encryption (AI_ENCRYPTION_KEY set)', () => {
  beforeEach(() => {
    process.env.AI_ENCRYPTION_KEY = KEY_32
    vi.resetModules()
  })

  it('round-trips a key to ciphertext and back', async () => {
    const { encryptApiKey, decryptApiKey } = await loadEncryption()
    const plaintext = 'sk-proj-1234567890abcdef'
    const stored = await encryptApiKey(plaintext)
    expect(stored).not.toBe(plaintext)
    expect(await decryptApiKey(stored)).toBe(plaintext)
  })

  it('produces unique ciphertext for the same plaintext (randomized IV)', async () => {
    const { encryptApiKey } = await loadEncryption()
    const a = await encryptApiKey('sk-test-abcdef')
    const b = await encryptApiKey('sk-test-abcdef')
    expect(a).not.toBe(b)
  })

  it('decrypting garbage falls back to the input instead of throwing', async () => {
    const { decryptApiKey } = await loadEncryption()
    expect(await decryptApiKey('not-a-valid-ciphertext')).toBe('not-a-valid-ciphertext')
  })
})

describe('encryption (dev fallback, no AI_ENCRYPTION_KEY)', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'development'
    delete process.env.AI_ENCRYPTION_KEY
    vi.resetModules()
  })

  it('stores plaintext and returns it as-is (local dev only) with a one-time warning', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { encryptApiKey, decryptApiKey } = await loadEncryption()

    const stored = await encryptApiKey('sk-dev')
    expect(stored).toBe('sk-dev')
    expect(await decryptApiKey(stored)).toBe('sk-dev')
    expect(await encryptApiKey('sk-dev-2')).toBe('sk-dev-2')

    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/AI_ENCRYPTION_KEY/)
  })

  it('falls back to plaintext with a one-time warning when AI_ENCRYPTION_KEY is malformed in dev', async () => {
    process.env.AI_ENCRYPTION_KEY = 'too-short'
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { encryptApiKey, decryptApiKey } = await loadEncryption()

    expect(await encryptApiKey('sk-dev')).toBe('sk-dev')
    expect(await decryptApiKey('sk-dev')).toBe('sk-dev')

    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/AI_ENCRYPTION_KEY/)
  })
})

describe('encryption (production fail-closed)', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'production'
    vi.resetModules()
  })

  it('throws when AI_ENCRYPTION_KEY is missing in production', async () => {
    delete process.env.AI_ENCRYPTION_KEY
    const { encryptApiKey, decryptApiKey } = await loadEncryption()
    await expect(encryptApiKey('sk-prod')).rejects.toThrow(/AI_ENCRYPTION_KEY/)
    await expect(decryptApiKey('sk-prod')).rejects.toThrow(/AI_ENCRYPTION_KEY/)
  })

  it('throws when AI_ENCRYPTION_KEY does not decode to 32 bytes in production', async () => {
    process.env.AI_ENCRYPTION_KEY = Buffer.alloc(16, 0x5a).toString('base64')
    const { encryptApiKey, decryptApiKey } = await loadEncryption()
    await expect(encryptApiKey('sk-prod')).rejects.toThrow(/AI_ENCRYPTION_KEY/)
    await expect(decryptApiKey('sk-prod')).rejects.toThrow(/AI_ENCRYPTION_KEY/)
  })

  it('throws when AI_ENCRYPTION_KEY is malformed in production', async () => {
    process.env.AI_ENCRYPTION_KEY = 'not-a-valid-key'
    const { encryptApiKey } = await loadEncryption()
    await expect(encryptApiKey('sk-prod')).rejects.toThrow(/AI_ENCRYPTION_KEY/)
  })

  it('encrypts and decrypts normally when AI_ENCRYPTION_KEY is valid in production', async () => {
    process.env.AI_ENCRYPTION_KEY = KEY_32
    const { encryptApiKey, decryptApiKey } = await loadEncryption()
    const stored = await encryptApiKey('sk-prod-valid')
    expect(stored).not.toBe('sk-prod-valid')
    expect(await decryptApiKey(stored)).toBe('sk-prod-valid')
  })
})