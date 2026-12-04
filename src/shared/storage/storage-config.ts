import { join } from 'path';
import { parseInt } from '@common/utils';
import type { ResolvedStorageConfig, StorageDriverName } from './storage.types';

const DEFAULT_SIGNED_URL_EXPIRES_IN = 900;
const DEFAULT_REGION = 'us-west-2';

type EnvLike = Record<string, string | undefined>;

export function resolveStorageDriver(
  env: EnvLike = process.env,
): StorageDriverName {
  return env.STORAGE_DRIVER?.trim().toLowerCase() === 's3' ? 's3' : 'disk';
}

/**
 * Prefer `S3_BUCKET` (one bucket per env secret — the reliable path).
 * Otherwise pick `S3_BUCKET_TESTING|STAGING|PRODUCTION` using `BRANCH_NAME`
 * (not NODE_ENV — ECS sets NODE_ENV=production on every stage). Do not rely
 * on `production/rivergrand/files-s3` being readable from testing/staging.
 */
export function resolveS3Bucket(env: EnvLike = process.env): string {
  const explicit = env.S3_BUCKET?.trim();
  if (explicit) return explicit;

  const branch = (env.BRANCH_NAME ?? '').trim().toLowerCase();
  if (branch === 'staging') {
    return env.S3_BUCKET_STAGING?.trim() ?? '';
  }
  if (branch === 'main' || branch === 'production' || branch === 'prod') {
    return env.S3_BUCKET_PRODUCTION?.trim() ?? '';
  }
  return env.S3_BUCKET_TESTING?.trim() ?? '';
}

export function resolveStorageConfig(
  env: EnvLike = process.env,
): ResolvedStorageConfig {
  const driver = resolveStorageDriver(env);
  const uploadsRoot = join(process.cwd(), 'uploads');

  if (driver === 'disk') {
    return { driver, uploadsRoot };
  }

  const bucket = resolveS3Bucket(env);
  const region = env.AWS_REGION?.trim() || DEFAULT_REGION;
  const accessKeyId = env.AWS_ACCESS_KEY_ID?.trim() ?? '';
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY?.trim() ?? '';
  const signedUrlExpiresIn =
    parseInt(env.S3_SIGNED_URL_EXPIRES_IN) || DEFAULT_SIGNED_URL_EXPIRES_IN;

  const missing: string[] = [];
  if (!bucket) missing.push('S3_BUCKET');
  if (!accessKeyId) missing.push('AWS_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('AWS_SECRET_ACCESS_KEY');
  if (missing.length > 0) {
    throw new Error(
      `STORAGE_DRIVER=s3 requires ${missing.join(', ')}. ` +
        'Set them on each env secret (testing|staging|production/rivergrand/secrets). ' +
        'Use STORAGE_DRIVER=disk for local development. See DEPLOYMENT.md.',
    );
  }

  return {
    driver,
    uploadsRoot,
    s3: {
      region,
      bucket,
      accessKeyId,
      secretAccessKey,
      signedUrlExpiresIn,
    },
  };
}
