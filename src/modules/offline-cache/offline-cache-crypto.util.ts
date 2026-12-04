import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'crypto';

export const OFFLINE_CACHE_CIPHER = 'aes-256-gcm';
export const OFFLINE_CACHE_KEY_VERSION = 'v1';

export interface OfflineCacheEnvelope {
  alg: typeof OFFLINE_CACHE_CIPHER;
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface OfflineCacheKeyContext {
  userId: string;
  orgId: string;
  loginKey: string;
}

function requireSecret(secret?: string): string {
  const value = (secret ?? process.env.SECRET_KEY ?? '').trim();
  if (!value) {
    throw new Error('SECRET_KEY is required for offline cache encryption');
  }
  return value;
}

/**
 * Stable, non-secret identifier for a session's cache key. Lets the device
 * tell which key a stored envelope needs without revealing the key itself.
 */
export function offlineCacheKeyId(ctx: OfflineCacheKeyContext): string {
  return createHmac('sha256', 'offline-cache-key-id')
    .update(`${OFFLINE_CACHE_KEY_VERSION}:${ctx.userId}:${ctx.loginKey}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Derives the 256-bit key that encrypts one user's offline cache for one login
 * session. A new login gets a new key, so data cached under a logged-out or
 * revoked session can never be opened again once the device drops the key.
 */
export function deriveOfflineCacheKey(
  ctx: OfflineCacheKeyContext,
  secret?: string,
): Buffer {
  return createHmac('sha256', requireSecret(secret))
    .update(
      `offline-cache:${OFFLINE_CACHE_KEY_VERSION}:${ctx.userId}:${ctx.orgId}:${ctx.loginKey}`,
    )
    .digest();
}

export function encryptOfflineCachePayload(
  payload: unknown,
  key: Buffer,
  keyId: string,
): OfflineCacheEnvelope {
  if (key.length !== 32) {
    throw new Error('Offline cache key must be 32 bytes');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv(OFFLINE_CACHE_CIPHER, key, iv);
  // Bind the key id as AAD so an envelope cannot be replayed under another key id.
  cipher.setAAD(Buffer.from(keyId, 'utf8'));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  return {
    alg: OFFLINE_CACHE_CIPHER,
    keyId,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function decryptOfflineCachePayload<T = unknown>(
  envelope: OfflineCacheEnvelope,
  key: Buffer,
): T {
  const decipher = createDecipheriv(
    OFFLINE_CACHE_CIPHER,
    key,
    Buffer.from(envelope.iv, 'base64'),
  );
  decipher.setAAD(Buffer.from(envelope.keyId, 'utf8'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plain) as T;
}
