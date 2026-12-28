import '@tanstack/react-start/server-only'
/**
 * Simple AES-GCM encryption for storing API keys at rest.
 * Master key is derived from AI_ENCRYPTION_KEY env var (32 bytes base64).
 * Fails closed in production if AI_ENCRYPTION_KEY is missing or invalid.
 * In non-production environments, falls back to plaintext with a one-time warning.
 */

const ALGO = 'AES-GCM'
const KEY_LENGTH = 32 // 256 bits
const IV_LENGTH = 12 // 96 bits for GCM

let masterKeyPromise: Promise<CryptoKey | null> | null = null
let hasWarnedPlaintextFallback = false

function warnPlaintextFallbackOnce(reason: string): void {
  if (hasWarnedPlaintextFallback) return
  hasWarnedPlaintextFallback = true
  console.warn(
    `[ai/encryption] ${reason}. Falling back to plaintext API key storage (non-production only).`,
  )
}

async function getMasterKey(): Promise<CryptoKey | null> {
  if (masterKeyPromise) return masterKeyPromise

  const isProd = process.env.NODE_ENV === 'production'
  const b64 = process.env.AI_ENCRYPTION_KEY?.trim()

  if (!b64) {
    if (isProd) {
      throw new Error(
        'AI_ENCRYPTION_KEY is required in production (expected 32 bytes base64-encoded).',
      )
    }
    warnPlaintextFallbackOnce('AI_ENCRYPTION_KEY is not set')
    return null
  }

  let raw: Buffer<ArrayBuffer>
  try {
    raw = Buffer.from(b64, 'base64')
  } catch {
    raw = Buffer.alloc(0)
  }

  if (raw.length !== KEY_LENGTH) {
    if (isProd) {
      throw new Error(
        `AI_ENCRYPTION_KEY is invalid in production (expected ${KEY_LENGTH} decoded bytes, got ${raw.length}).`,
      )
    }
    warnPlaintextFallbackOnce(
      `AI_ENCRYPTION_KEY is invalid (expected ${KEY_LENGTH} decoded bytes, got ${raw.length})`,
    )
    return null
  }

  masterKeyPromise = crypto.subtle
    .importKey('raw', raw, ALGO, false, ['encrypt', 'decrypt'])
    .catch((err: unknown) => {
      masterKeyPromise = null
      if (isProd) {
        throw new Error(
          `Failed to import AI_ENCRYPTION_KEY in production: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
      warnPlaintextFallbackOnce('AI_ENCRYPTION_KEY could not be imported')
      return null
    })

  return masterKeyPromise
}

export async function encryptApiKey(plaintext: string): Promise<string> {
  const key = await getMasterKey()
  if (!key) return plaintext // dev fallback: store plaintext

  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const encoded = new TextEncoder().encode(plaintext)
  const cipher = await crypto.subtle.encrypt({ name: ALGO, iv }, key, encoded)
  const combined = Buffer.concat([Buffer.from(iv), Buffer.from(cipher)])
  return combined.toString('base64')
}

export async function decryptApiKey(ciphertext: string): Promise<string> {
  const key = await getMasterKey()
  if (!key) return ciphertext // dev fallback: return as-is

  try {
    const combined = Buffer.from(ciphertext, 'base64')
    if (combined.length < IV_LENGTH + 1) return ciphertext
    const iv = combined.subarray(0, IV_LENGTH)
    const data = combined.subarray(IV_LENGTH)
    const decrypted = await crypto.subtle.decrypt({ name: ALGO, iv }, key, data)
    return new TextDecoder().decode(decrypted)
  } catch {
    return ciphertext // corrupted or legacy plaintext
  }
}