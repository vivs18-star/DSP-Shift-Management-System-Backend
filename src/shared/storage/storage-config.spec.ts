import {
  resolveS3Bucket,
  resolveStorageConfig,
  resolveStorageDriver,
} from './storage-config';

describe('resolveStorageDriver', () => {
  it('defaults to disk', () => {
    expect(resolveStorageDriver({})).toBe('disk');
    expect(resolveStorageDriver({ STORAGE_DRIVER: 'DISK' })).toBe('disk');
  });

  it('selects s3 when STORAGE_DRIVER=s3', () => {
    expect(resolveStorageDriver({ STORAGE_DRIVER: 's3' })).toBe('s3');
  });
});

describe('resolveS3Bucket', () => {
  const buckets = {
    S3_BUCKET_TESTING: 'rivergrand-files-testing-133458266866',
    S3_BUCKET_STAGING: 'rivergrand-files-staging-133458266866',
    S3_BUCKET_PRODUCTION: 'rivergrand-files-production-133458266866',
  };

  it('prefers S3_BUCKET when set', () => {
    expect(resolveS3Bucket({ ...buckets, S3_BUCKET: 'explicit-bucket' })).toBe(
      'explicit-bucket',
    );
  });

  it('picks by BRANCH_NAME, not NODE_ENV', () => {
    expect(
      resolveS3Bucket({
        ...buckets,
        BRANCH_NAME: 'testing',
        NODE_ENV: 'production',
      }),
    ).toBe(buckets.S3_BUCKET_TESTING);

    expect(resolveS3Bucket({ ...buckets, BRANCH_NAME: 'staging' })).toBe(
      buckets.S3_BUCKET_STAGING,
    );

    expect(resolveS3Bucket({ ...buckets, BRANCH_NAME: 'main' })).toBe(
      buckets.S3_BUCKET_PRODUCTION,
    );

    expect(resolveS3Bucket({ ...buckets, BRANCH_NAME: 'production' })).toBe(
      buckets.S3_BUCKET_PRODUCTION,
    );

    expect(resolveS3Bucket({ ...buckets, BRANCH_NAME: 'prod' })).toBe(
      buckets.S3_BUCKET_PRODUCTION,
    );
  });

  it('treats unknown BRANCH_NAME (including development-aws) as testing', () => {
    expect(
      resolveS3Bucket({ ...buckets, BRANCH_NAME: 'development-aws' }),
    ).toBe(buckets.S3_BUCKET_TESTING);
  });
});

describe('resolveStorageConfig', () => {
  it('returns disk config without AWS credentials', () => {
    const config = resolveStorageConfig({ STORAGE_DRIVER: 'disk' });
    expect(config.driver).toBe('disk');
    expect(config.s3).toBeUndefined();
    expect(config.uploadsRoot).toMatch(/uploads$/);
  });

  it('requires bucket and IAM keys for s3', () => {
    expect(() => resolveStorageConfig({ STORAGE_DRIVER: 's3' })).toThrow(
      /S3_BUCKET/,
    );
  });

  it('builds s3 options from env', () => {
    const config = resolveStorageConfig({
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'rivergrand-files-testing-133458266866',
      AWS_REGION: 'us-west-2',
      AWS_ACCESS_KEY_ID: 'AKIATEST',
      AWS_SECRET_ACCESS_KEY: 'secret',
      S3_SIGNED_URL_EXPIRES_IN: '600',
    });
    expect(config.driver).toBe('s3');
    expect(config.s3).toEqual({
      region: 'us-west-2',
      bucket: 'rivergrand-files-testing-133458266866',
      accessKeyId: 'AKIATEST',
      secretAccessKey: 'secret',
      signedUrlExpiresIn: 600,
    });
  });

  it('requires IAM keys even when S3_BUCKET is set', () => {
    expect(() =>
      resolveStorageConfig({
        STORAGE_DRIVER: 's3',
        S3_BUCKET: 'rivergrand-files-testing-133458266866',
      }),
    ).toThrow(/AWS_ACCESS_KEY_ID/);
  });

  it('defaults signed URL TTL to 900 seconds', () => {
    const config = resolveStorageConfig({
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'rivergrand-files-testing-133458266866',
      AWS_ACCESS_KEY_ID: 'AKIATEST',
      AWS_SECRET_ACCESS_KEY: 'secret',
    });
    expect(config.s3?.signedUrlExpiresIn).toBe(900);
  });
});
