import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserStatus } from '@common/constants';
import { User } from '@modules/user/entities/user.entity';
import { AuthRevokedSession } from './entities/auth-revoked-session.entity';

/** Refresh tokens live 7 days; a revocation row is only useful that long. */
export const REVOKED_SESSION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * How long a bearer-session check (user active + session not revoked) is
 * cached per worker. Keeps JwtStrategy off the database on most requests
 * (a per-request lookup once exhausted the pool) while bounding how long a
 * deactivated user or a revoked session keeps working.
 */
export const SESSION_CHECK_CACHE_TTL_MS = 30_000;
const SESSION_CHECK_CACHE_MAX_ENTRIES = 10_000;

export const SESSION_REVOKED_MESSAGE = 'Session has been signed out or revoked';

type SessionCheck = { problem: string | null; checkedAt: number };

/**
 * Tracks JWT sessions (by `login_key`) that were ended by logout or revoked,
 * so their refresh tokens cannot mint new access tokens and they cannot pull
 * a fresh offline-cache snapshot.
 */
@Injectable()
export class AuthSessionService {
  private readonly sessionChecks = new Map<string, SessionCheck>();

  constructor(
    @InjectRepository(AuthRevokedSession)
    private readonly revokedRepo: Repository<AuthRevokedSession>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async revokeSession(
    userId: string,
    loginKey: string,
    expiresAt?: Date | null,
  ): Promise<void> {
    const key = loginKey.trim();
    if (!key) return;
    await this.revokedRepo.upsert(
      {
        loginKey: key,
        userId,
        revokedAt: new Date(),
        expiresAt:
          expiresAt ?? new Date(Date.now() + REVOKED_SESSION_RETENTION_MS),
      },
      ['loginKey'],
    );
    this.sessionChecks.delete(this.sessionCheckKey(userId, key));
  }

  async isSessionRevoked(loginKey: string | null | undefined): Promise<boolean> {
    const key = loginKey?.trim();
    if (!key) return false;
    const count = await this.revokedRepo.count({ where: { loginKey: key } });
    return count > 0;
  }

  async assertSessionActive(loginKey: string | null | undefined): Promise<void> {
    if (await this.isSessionRevoked(loginKey)) {
      throw new UnauthorizedException(SESSION_REVOKED_MESSAGE);
    }
  }

  /**
   * MED-SEC-01: bearer (access-token) check run by JwtStrategy. Rejects a
   * removed or inactive user and a session whose `login_key` was revoked
   * (logout, password change, refresh-token reuse). Results are cached per
   * worker for {@link SESSION_CHECK_CACHE_TTL_MS}.
   */
  async assertAccessSessionUsable(
    userId: string,
    loginKey: string | null | undefined,
  ): Promise<void> {
    const key = this.sessionCheckKey(userId, loginKey);
    const now = Date.now();
    const cached = this.sessionChecks.get(key);
    let problem: string | null;
    if (cached && now - cached.checkedAt < SESSION_CHECK_CACHE_TTL_MS) {
      problem = cached.problem;
    } else {
      problem = await this.findAccessSessionProblem(userId, loginKey);
      if (this.sessionChecks.size >= SESSION_CHECK_CACHE_MAX_ENTRIES) {
        this.sessionChecks.clear();
      }
      this.sessionChecks.set(key, { problem, checkedAt: now });
    }
    if (problem) {
      throw new UnauthorizedException(problem);
    }
  }

  private async findAccessSessionProblem(
    userId: string,
    loginKey: string | null | undefined,
  ): Promise<string | null> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'status'],
    });
    if (!user) return 'User not found or has been removed';
    if (user.status === UserStatus.INACTIVE) return 'Account is inactive';
    if (await this.isSessionRevoked(loginKey)) return SESSION_REVOKED_MESSAGE;
    return null;
  }

  private sessionCheckKey(
    userId: string,
    loginKey: string | null | undefined,
  ): string {
    return `${userId}:${loginKey?.trim() ?? ''}`;
  }
}
