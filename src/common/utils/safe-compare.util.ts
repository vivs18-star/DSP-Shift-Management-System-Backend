import { createHash, timingSafeEqual } from 'crypto';

/**
 * Constant-time string comparison for shared secrets (service API keys).
 *
 * Both sides are hashed first so the buffers always have the same length:
 * `timingSafeEqual` throws on a length mismatch, and an early length check
 * would leak the secret's length through timing. Empty values never match.
 */
export function safeCompareSecret(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(provided, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}
