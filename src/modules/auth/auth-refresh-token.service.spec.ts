import { UnauthorizedException } from '@nestjs/common';
import {
  AuthRefreshTokenService,
  REFRESH_TOKEN_REUSE_GRACE_MS,
  REFRESH_TOKEN_REUSED_MESSAGE,
  hashRefreshToken,
} from './auth-refresh-token.service';

type Row = {
  tokenHash: string;
  userId: string;
  loginKey: string;
  issuedAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
};

/**
 * MED-SEC-01: refresh tokens were not stored, rotated or revoked. These run
 * the service against an in-memory table.
 */
describe('AuthRefreshTokenService (MED-SEC-01)', () => {
  let rows: Row[];
  let revokeSession: jest.Mock;
  let service: AuthRefreshTokenService;

  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      const actual = row[key as keyof Row];
      if (value && typeof value === 'object' && '_type' in value) {
        const op = value as { _type: string; _value?: unknown };
        if (op._type === 'isNull') return actual === null;
        if (op._type === 'not') return actual !== op._value;
        if (op._type === 'moreThan') {
          return (actual as Date).getTime() > (op._value as Date).getTime();
        }
      }
      return actual === value;
    });

  beforeEach(() => {
    rows = [];
    revokeSession = jest.fn().mockResolvedValue(undefined);
    const repo = {
      insert: jest.fn((row: Row) => {
        if (rows.some((r) => r.tokenHash === row.tokenHash)) {
          return Promise.reject(new Error('duplicate key'));
        }
        rows.push({ ...row });
        return Promise.resolve({});
      }),
      update: jest.fn(
        (where: Record<string, unknown>, patch: Partial<Row>) => {
          const hit = rows.filter((r) => matches(r, where));
          hit.forEach((r) => Object.assign(r, patch));
          return Promise.resolve({ affected: hit.length });
        },
      ),
      findOne: jest.fn(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(rows.find((r) => matches(r, where)) ?? null),
      ),
      count: jest.fn(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(rows.filter((r) => matches(r, where)).length),
      ),
      find: jest.fn(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(rows.filter((r) => matches(r, where))),
      ),
    };
    service = new AuthRefreshTokenService(
      repo as never,
      { revokeSession } as never,
    );
  });

  it('stores only a hash of the issued refresh token', async () => {
    await service.recordIssued('refresh-jwt', 'user-1', 'login-1');

    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashRefreshToken('refresh-jwt'));
    expect(rows[0].tokenHash).not.toContain('refresh-jwt');
  });

  it('rotates a stored token on first use', async () => {
    await service.recordIssued('refresh-jwt', 'user-1', 'login-1');

    await expect(
      service.consume('refresh-jwt', 'user-1', 'login-1'),
    ).resolves.toBe('rotated');
    expect(rows[0].usedAt).toBeInstanceOf(Date);
  });

  it('allows a concurrent re-use within the grace window', async () => {
    await service.recordIssued('refresh-jwt', 'user-1', 'login-1');
    await service.consume('refresh-jwt', 'user-1', 'login-1');

    await expect(
      service.consume('refresh-jwt', 'user-1', 'login-1'),
    ).resolves.toBe('grace');
    expect(revokeSession).not.toHaveBeenCalled();
  });

  it('revokes the session when a rotated token is replayed later', async () => {
    await service.recordIssued('refresh-jwt', 'user-1', 'login-1');
    await service.consume('refresh-jwt', 'user-1', 'login-1');
    rows[0].usedAt = new Date(Date.now() - REFRESH_TOKEN_REUSE_GRACE_MS - 1);

    await expect(
      service.consume('refresh-jwt', 'user-1', 'login-1'),
    ).rejects.toThrow(new UnauthorizedException(REFRESH_TOKEN_REUSED_MESSAGE));
    expect(revokeSession).toHaveBeenCalledWith('user-1', 'login-1');
  });

  it('adopts a legacy (unstored) token once for a session with no stored tokens', async () => {
    await expect(
      service.consume('legacy-jwt', 'user-1', 'login-1'),
    ).resolves.toBe('legacy');
    expect(rows).toHaveLength(1);
    expect(rows[0].usedAt).toBeInstanceOf(Date);
  });

  it('refuses an unstored token for a session that already rotates', async () => {
    await service.recordIssued('current-jwt', 'user-1', 'login-1');

    await expect(
      service.consume('forged-or-old-jwt', 'user-1', 'login-1'),
    ).rejects.toThrow(REFRESH_TOKEN_REUSED_MESSAGE);
    expect(revokeSession).toHaveBeenCalledWith('user-1', 'login-1');
  });

  it('refuses a stored token presented for another user', async () => {
    await service.recordIssued('refresh-jwt', 'user-1', 'login-1');
    await service.consume('refresh-jwt', 'user-1', 'login-1');

    await expect(
      service.consume('refresh-jwt', 'user-2', 'login-1'),
    ).rejects.toThrow('Refresh token expired or invalid');
  });

  it('revokes every other live session on password change', async () => {
    await service.recordIssued('a', 'user-1', 'login-current');
    await service.recordIssued('b', 'user-1', 'login-phone');
    await service.recordIssued('c', 'user-1', 'login-phone');
    await service.recordIssued('d', 'user-1', 'login-tablet');
    await service.recordIssued('e', 'user-2', 'login-other-user');

    await expect(
      service.revokeOtherSessions('user-1', 'login-current'),
    ).resolves.toBe(2);
    expect(revokeSession).toHaveBeenCalledWith('user-1', 'login-phone');
    expect(revokeSession).toHaveBeenCalledWith('user-1', 'login-tablet');
    expect(revokeSession).not.toHaveBeenCalledWith('user-1', 'login-current');
    expect(revokeSession).toHaveBeenCalledTimes(2);
  });
});
