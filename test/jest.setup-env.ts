/**
 * Unit-test environment defaults. CI has no .env file, and invite/reset/OTP
 * tokens are encrypted with SECRET_KEY (encrypt() throws without it).
 * A value already set (local .env, a spec's own override) is kept.
 */
process.env.SECRET_KEY ??= 'unit-test-secret-key-not-for-production-use';

export {};
