import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { SANDBOX_API_KEY_PREFIX } from './developer-applications.constants';

const KEY_ID_BYTES = 6; // 12 hex chars, stored as the lookup/display prefix
const SECRET_BYTES = 32; // 64 hex chars, never stored

const SANDBOX_API_KEY_PATTERN = new RegExp(
  `^${SANDBOX_API_KEY_PREFIX}([0-9a-f]{${KEY_ID_BYTES * 2}})_([0-9a-f]{${SECRET_BYTES * 2}})$`,
);

export interface GeneratedSandboxApiKey {
  /** Full plaintext key. Returned to the caller once, never stored. */
  apiKey: string;
  /** Non-secret part (`rg_sandbox_<id>`), stored for lookup and display. */
  keyPrefix: string;
  /** SHA-256 hex digest of the full key. */
  secretHash: string;
}

export const hashSandboxApiKey = (apiKey: string): string =>
  createHash('sha256').update(apiKey, 'utf8').digest('hex');

export const generateSandboxApiKey = (): GeneratedSandboxApiKey => {
  const keyId = randomBytes(KEY_ID_BYTES).toString('hex');
  const secret = randomBytes(SECRET_BYTES).toString('hex');
  const keyPrefix = `${SANDBOX_API_KEY_PREFIX}${keyId}`;
  const apiKey = `${keyPrefix}_${secret}`;
  return { apiKey, keyPrefix, secretHash: hashSandboxApiKey(apiKey) };
};

/** Returns the stored lookup prefix, or null when the key is malformed. */
export const parseSandboxApiKey = (
  apiKey: string | null | undefined,
): { keyPrefix: string } | null => {
  if (typeof apiKey !== 'string') return null;
  const match = SANDBOX_API_KEY_PATTERN.exec(apiKey.trim());
  if (!match) return null;
  return { keyPrefix: `${SANDBOX_API_KEY_PREFIX}${match[1]}` };
};

/** Constant-time comparison of a presented key against a stored hash. */
export const sandboxApiKeyMatchesHash = (
  apiKey: string,
  secretHash: string | null | undefined,
): boolean => {
  if (!secretHash) return false;
  const presented = Buffer.from(hashSandboxApiKey(apiKey.trim()), 'hex');
  const stored = Buffer.from(secretHash, 'hex');
  return (
    presented.length === stored.length && timingSafeEqual(presented, stored)
  );
};

export const maskSandboxKeyPrefix = (keyPrefix: string): string =>
  `${keyPrefix}_****`;
