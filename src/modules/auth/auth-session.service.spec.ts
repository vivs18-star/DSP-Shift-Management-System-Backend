import { UserStatus } from '@common/constants';
import {
  AuthSessionService,
  SESSION_CHECK_CACHE_TTL_MS,
  SESSION_REVOKED_MESSAGE,
} from './auth-session.service';

/**
 * MED-SEC-01: JwtStrategy never checked the user or the session, so a
 * deactivated user or a logged-out session kept working on its access token.
 */
describe('AuthSessionService.assertAccessSessionUsable (MED-SEC-01)', () => {
  let revokedKeys: Set<string>;
  let user: { id: string; status: UserStatus } | null;
  let userRepo: { findOne: jest.Mock };
  let service: AuthSessionService;

  beforeEach(() => {
    revokedKeys = new Set();
    user = { id: 'user-1', status: UserStatus.ACTIVE };
    userRepo = { findOne: jest.fn(() => Promise.resolve(user)) };
    const revokedRepo = {
      count: jest.fn(({ where }: { where: { loginKey: string } }) =>
        Promise.resolve(revokedKeys.has(where.loginKey) ? 1 : 0),
      ),
      upsert: jest.fn((row: { loginKey: string }) => {
        revokedKeys.add(row.loginKey);
        return Promise.resolve({});
      }),
    };
    service = new AuthSessionService(revokedRepo as never, userRepo as never);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('accepts an active user with a live session', async () => {
    await expect(
      service.assertAccessSessionUsable('user-1', 'login-1'),
    ).resolves.toBeUndefined();
  });

  it('rejects an inactive user', async () => {
    user = { id: 'user-1', status: UserStatus.INACTIVE };

    await expect(
      service.assertAccessSessionUsable('user-1', 'login-1'),
    ).rejects.toThrow('Account is inactive');
  });

  it('rejects a removed user', async () => {
    user = null;

    await expect(
      service.assertAccessSessionUsable('user-1', 'login-1'),
    ).rejects.toThrow('User not found or has been removed');
  });

  it('rejects a session whose login_key was revoked', async () => {
    revokedKeys.add('login-1');

    await expect(
      service.assertAccessSessionUsable('user-1', 'login-1'),
    ).rejects.toThrow(SESSION_REVOKED_MESSAGE);
  });

  it('stops accepting a session on this worker as soon as it is revoked here', async () => {
    await service.assertAccessSessionUsable('user-1', 'login-1');
    await service.revokeSession('user-1', 'login-1');

    await expect(
      service.assertAccessSessionUsable('user-1', 'login-1'),
    ).rejects.toThrow(SESSION_REVOKED_MESSAGE);
  });

  it('caches the check briefly instead of hitting the DB on every request', async () => {
    jest.useFakeTimers();
    await service.assertAccessSessionUsable('user-1', 'login-1');
    await service.assertAccessSessionUsable('user-1', 'login-1');
    expect(userRepo.findOne).toHaveBeenCalledTimes(1);

    user = { id: 'user-1', status: UserStatus.INACTIVE };
    jest.advanceTimersByTime(SESSION_CHECK_CACHE_TTL_MS + 1);

    await expect(
      service.assertAccessSessionUsable('user-1', 'login-1'),
    ).rejects.toThrow('Account is inactive');
    expect(userRepo.findOne).toHaveBeenCalledTimes(2);
  });
});
