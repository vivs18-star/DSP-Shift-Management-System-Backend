import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from 'crypto';

export const OFFLINE_SYNC_CIPHER = 'aes-256-gcm';
export const OFFLINE_SYNC_KEY_VERSION = 'v1';

export interface OfflineSyncEncryptedPayload {
  keyVersion: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface OfflineSyncPayloadContext {
  orgId: string;
  actionId: string;
}

function requireSecret(secret?: string): string {
  const value = (secret ?? process.env.SECRET_KEY ?? '').trim();
  if (!value) {
    throw new Error('SECRET_KEY is required for offline sync encryption');
  }
  return value;
}

/** Per-organization 256-bit key for queued offline actions at rest. */
export function deriveOfflineSyncKey(orgId: string, secret?: string): Buffer {
  return createHmac('sha256', requireSecret(secret))
    .update(`offline-sync:${OFFLINE_SYNC_KEY_VERSION}:${orgId}`)
    .digest();
}

/** Binds the ciphertext to its row, so it cannot be swapped onto another action. */
function additionalData(ctx: OfflineSyncPayloadContext): Buffer {
  return Buffer.from(
    `offline-sync:${OFFLINE_SYNC_KEY_VERSION}:${ctx.orgId}:${ctx.actionId}`,
    'utf8',
  );
}

export function encryptOfflineSyncPayload(
  payload: unknown,
  ctx: OfflineSyncPayloadContext,
  secret?: string,
): OfflineSyncEncryptedPayload {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    OFFLINE_SYNC_CIPHER,
    deriveOfflineSyncKey(ctx.orgId, secret),
    iv,
  );
  cipher.setAAD(additionalData(ctx));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload ?? null), 'utf8'),
    cipher.final(),
  ]);
  return {
    keyVersion: OFFLINE_SYNC_KEY_VERSION,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function decryptOfflineSyncPayload<T = unknown>(
  encrypted: OfflineSyncEncryptedPayload,
  ctx: OfflineSyncPayloadContext,
  secret?: string,
): T {
  const decipher = createDecipheriv(
    OFFLINE_SYNC_CIPHER,
    deriveOfflineSyncKey(ctx.orgId, secret),
    Buffer.from(encrypted.iv, 'base64'),
  );
  decipher.setAAD(additionalData(ctx));
  decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plain) as T;
}

/** JSON with object keys sorted, so equal payloads hash equally. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}

/** SHA-256 of the action content; kept in the audit trail instead of the payload. */
export function offlineSyncPayloadHash(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}
