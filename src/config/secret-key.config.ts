import { isProductionEnv } from './cors.config';

/** Known placeholder values that must never be used as the encryption key. */
export const INSECURE_SECRET_KEY_VALUES = new Set([
  'defaultSecretKey',
  'changeme',
  'secret',
  'secretkey',
]);

export const MIN_SECRET_KEY_BYTES = 32;

/**
 * MED-SEC-07: SECRET_KEY encrypts reset, OTP and invite tokens. It used to
 * fall back to `'defaultSecretKey'` and still boot.
 *
 * Returns the problem with the key, or null when it is acceptable. A short key
 * is a problem in production only, so local setups with a throwaway key keep
 * working; a missing or placeholder key is refused everywhere.
 */
export function describeSecretKeyProblem(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const key = env.SECRET_KEY;
  if (!key || key.trim() === '') return 'SECRET_KEY is missing';
  if (INSECURE_SECRET_KEY_VALUES.has(key.trim())) {
    return 'SECRET_KEY is a known default value';
  }
  if (
    isProductionEnv(env) &&
    Buffer.byteLength(key, 'utf8') < MIN_SECRET_KEY_BYTES
  ) {
    return `SECRET_KEY is shorter than ${MIN_SECRET_KEY_BYTES} bytes`;
  }
  return null;
}

/** Throws at startup when SECRET_KEY is unusable. */
export function assertSecretKeyIsStrong(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const problem = describeSecretKeyProblem(env);
  if (problem) {
    throw new Error(`FATAL: ${problem}. Refusing to start.`);
  }
}
