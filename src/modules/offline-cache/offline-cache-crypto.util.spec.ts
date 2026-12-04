import {
  decryptOfflineCachePayload,
  deriveOfflineCacheKey,
  encryptOfflineCachePayload,
  offlineCacheKeyId,
} from './offline-cache-crypto.util';

const SECRET = 'unit-test-secret';
const ctx = { userId: 'user-1', orgId: 'org-1', loginKey: 'login-1' };

describe('offline cache crypto', () => {
  it('round-trips a payload with AES-256-GCM', () => {
    const key = deriveOfflineCacheKey(ctx, SECRET);
    const keyId = offlineCacheKeyId(ctx);
    const envelope = encryptOfflineCachePayload(
      { clients: [{ id: 'c1', firstName: 'Ada' }] },
      key,
      keyId,
    );

    expect(envelope.alg).toBe('aes-256-gcm');
    expect(envelope.ciphertext).not.toContain('"firstName"');
    expect(
      Buffer.from(envelope.ciphertext, 'base64').toString('utf8'),
    ).not.toContain('"firstName"');
    expect(decryptOfflineCachePayload(envelope, key)).toEqual({
      clients: [{ id: 'c1', firstName: 'Ada' }],
    });
  });

  it('derives a 32-byte key that differs per session, user and org', () => {
    const key = deriveOfflineCacheKey(ctx, SECRET);
    expect(key).toHaveLength(32);
    expect(
      deriveOfflineCacheKey({ ...ctx, loginKey: 'login-2' }, SECRET).equals(
        key,
      ),
    ).toBe(false);
    expect(
      deriveOfflineCacheKey({ ...ctx, userId: 'user-2' }, SECRET).equals(key),
    ).toBe(false);
    expect(
      deriveOfflineCacheKey({ ...ctx, orgId: 'org-2' }, SECRET).equals(key),
    ).toBe(false);
  });

  it("cannot be opened with another session's key", () => {
    const envelope = encryptOfflineCachePayload(
      { secret: true },
      deriveOfflineCacheKey(ctx, SECRET),
      offlineCacheKeyId(ctx),
    );
    const otherKey = deriveOfflineCacheKey(
      { ...ctx, userId: 'other-dsp' },
      SECRET,
    );
    expect(() => decryptOfflineCachePayload(envelope, otherKey)).toThrow();
  });

  it('detects tampering', () => {
    const key = deriveOfflineCacheKey(ctx, SECRET);
    const envelope = encryptOfflineCachePayload(
      { a: 1 },
      key,
      offlineCacheKeyId(ctx),
    );
    expect(() =>
      decryptOfflineCachePayload({ ...envelope, keyId: 'forged' }, key),
    ).toThrow();
  });

  it('requires a secret', () => {
    const previous = process.env.SECRET_KEY;
    delete process.env.SECRET_KEY;
    try {
      expect(() => deriveOfflineCacheKey(ctx, '')).toThrow(/SECRET_KEY/);
    } finally {
      if (previous !== undefined) process.env.SECRET_KEY = previous;
    }
  });
});
