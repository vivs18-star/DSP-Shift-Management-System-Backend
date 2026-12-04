/** Default lifetime of an offline bundle on the device (12 hours). */
export const OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS = 12 * 60 * 60;

/** Hard ceiling — cached PHI must never live on a device longer than 72 hours. */
export const OFFLINE_BUNDLE_MAX_TTL_SECONDS = 72 * 60 * 60;

/** Floor so a misconfigured env cannot make bundles expire immediately. */
export const OFFLINE_BUNDLE_MIN_TTL_SECONDS = 5 * 60;

/** Bump when the bundle payload shape changes in a breaking way. */
export const OFFLINE_BUNDLE_SCHEMA_VERSION = 1;

/**
 * Resolve the bundle TTL from config, clamped to the allowed window.
 * Non-numeric / missing values fall back to the default.
 */
export function resolveOfflineBundleTtlSeconds(
  raw: string | number | undefined | null,
): number {
  const parsed =
    typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return OFFLINE_BUNDLE_DEFAULT_TTL_SECONDS;
  }
  return Math.min(
    OFFLINE_BUNDLE_MAX_TTL_SECONDS,
    Math.max(OFFLINE_BUNDLE_MIN_TTL_SECONDS, Math.floor(parsed)),
  );
}
