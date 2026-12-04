/**
 * Backend API version and the native (mobile) app versions it supports.
 *
 * This is the source of truth for the compatibility matrix in
 * `docs/releases/COMPATIBILITY.md`. Change both together in the same PR.
 *
 * - API_VERSION: bump PATCH for fixes, MINOR for backward-compatible
 *   additions, MAJOR for breaking contract changes (which also require a
 *   raised MIN_SUPPORTED_APP_VERSION and a store build).
 * - MIN_SUPPORTED_APP_VERSION: native builds below this are blocked and told
 *   to update (forced upgrade).
 * - LATEST_APP_VERSION: newest store build; builds below it (but at or above
 *   the minimum) get a soft "update available" prompt.
 *
 * During a hotfix the two app-version values can be overridden at runtime via
 * `MOBILE_MIN_SUPPORTED_APP_VERSION` / `MOBILE_LATEST_APP_VERSION` without a
 * code change (see docs/releases/ROLLBACK-AND-HOTFIX.md).
 */
export const API_VERSION = '1.0.0';
export const MIN_SUPPORTED_APP_VERSION = '1.0.0';
export const LATEST_APP_VERSION = '1.0.0';

export type AppCompatibilityStatus =
  | 'supported'
  | 'update_recommended'
  | 'update_required';

export interface AppCompatibilityPolicy {
  apiVersion: string;
  minSupportedAppVersion: string;
  latestAppVersion: string;
}

export interface AppCompatibilityResult extends AppCompatibilityPolicy {
  appVersion: string | null;
  status: AppCompatibilityStatus | null;
}

type SemverTuple = [number, number, number];

const SEMVER_PATTERN = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/i;

/**
 * Parses "1", "1.2", "1.2.3", "v1.2.3", "1.2.3-beta.1" or "1.2.3+45".
 * Pre-release and build suffixes are ignored. Returns null when invalid.
 */
export function parseSemver(value: string): SemverTuple | null {
  const match = SEMVER_PATTERN.exec(value.trim());
  if (!match) return null;
  const [, major, minor = '0', patch = '0'] = match;
  return [Number(major), Number(minor), Number(patch)];
}

/** Returns -1, 0 or 1. Throws when either value is not a valid version. */
export function compareSemver(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) {
    throw new Error(`Invalid version: ${!left ? a : b}`);
  }
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

function pickVersion(override: string | undefined, fallback: string): string {
  const trimmed = override?.trim();
  return trimmed && parseSemver(trimmed) ? trimmed : fallback;
}

/** Current policy, with optional env overrides for hotfix forced upgrades. */
export function getAppCompatibilityPolicy(
  env: NodeJS.ProcessEnv = process.env,
): AppCompatibilityPolicy {
  const minSupportedAppVersion = pickVersion(
    env.MOBILE_MIN_SUPPORTED_APP_VERSION,
    MIN_SUPPORTED_APP_VERSION,
  );
  let latestAppVersion = pickVersion(
    env.MOBILE_LATEST_APP_VERSION,
    LATEST_APP_VERSION,
  );
  if (compareSemver(latestAppVersion, minSupportedAppVersion) < 0) {
    latestAppVersion = minSupportedAppVersion;
  }
  return { apiVersion: API_VERSION, minSupportedAppVersion, latestAppVersion };
}

/**
 * Evaluates a native app version against the policy. A missing version
 * returns the policy with a null status. Throws on an invalid version.
 */
export function evaluateAppCompatibility(
  appVersion: string | undefined | null,
  policy: AppCompatibilityPolicy = getAppCompatibilityPolicy(),
): AppCompatibilityResult {
  const trimmed = appVersion?.trim();
  if (!trimmed) {
    return { ...policy, appVersion: null, status: null };
  }
  if (!parseSemver(trimmed)) {
    throw new Error(`Invalid version: ${trimmed}`);
  }

  let status: AppCompatibilityStatus = 'supported';
  if (compareSemver(trimmed, policy.minSupportedAppVersion) < 0) {
    status = 'update_required';
  } else if (compareSemver(trimmed, policy.latestAppVersion) < 0) {
    status = 'update_recommended';
  }
  return { ...policy, appVersion: trimmed, status };
}
