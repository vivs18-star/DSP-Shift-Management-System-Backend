import { existsSync, readFileSync } from 'fs';
import * as tls from 'tls';

export type DbSslOptions = false | { rejectUnauthorized: true; ca?: string };

type Env = Record<string, string | undefined>;

/**
 * TLS settings for the Postgres connection (LOW-SEC-05).
 *
 * - `DB_SSL=false` turns TLS off (local Postgres without TLS).
 * - In `NODE_ENV=development` TLS is off unless `DB_SSL=true`.
 * - Everywhere else the server certificate is always verified
 *   (`rejectUnauthorized: true`), against the CA bundle at `DB_SSL_CA_PATH`
 *   (the RDS global bundle, baked into the Docker image).
 * - In production a missing CA file fails boot instead of silently trusting
 *   any certificate.
 * - Outside production, with no CA file, the system CA store is used.
 */
export function resolveDbSsl(env: Env = process.env): DbSslOptions {
  if (env.DB_SSL === 'false') return false;
  if (env.NODE_ENV === 'development' && env.DB_SSL !== 'true') return false;

  const isProduction = env.NODE_ENV === 'production';
  const caPath = env.DB_SSL_CA_PATH?.trim();

  if (caPath && existsSync(caPath)) {
    // Keep the public roots too: `ca` replaces Node's default trust store, and
    // RDS Proxy endpoints present Amazon Trust Services certificates that are
    // in the public store rather than the RDS bundle.
    const bundle = readFileSync(caPath, 'utf8');
    return {
      rejectUnauthorized: true,
      ca: [...tls.rootCertificates, bundle].join('\n'),
    };
  }

  if (isProduction) {
    throw new Error(
      caPath
        ? `Database CA bundle not found at DB_SSL_CA_PATH=${caPath}; refusing to start without certificate verification.`
        : 'DB_SSL_CA_PATH is not set; refusing to start in production without a database CA bundle.',
    );
  }

  return { rejectUnauthorized: true };
}
