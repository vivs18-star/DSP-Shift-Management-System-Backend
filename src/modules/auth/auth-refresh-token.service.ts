import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { IsNull, MoreThan, Not, Repository } from 'typeorm';
import { AuthRefreshToken } from './entities/auth-refresh-token.entity';
import {
  AuthSessionService,
  REVOKED_SESSION_RETENTION_MS,
} from './auth-session.service';

/**
 * A rotated refresh token may be presented again for this long without being
 * treated as stolen. Several tabs / API clients can hit `/auth/refresh-token`
 * with the same token at once (until the frontend shares one refresh
 * promise, MED-BUG-24); each of them gets a fresh pair for the same session.
 */
export const REFRESH_TOKEN_REUSE_GRACE_MS = 60_000;

export const REFRESH_TOKEN_REUSED_MESSAGE =
  'Refresh token was already used; the session has been revoked';

export type RefreshTokenConsumeResult = 'rotated' | 'grace' | 'legacy';

export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

/**
 * MED-SEC-01: server-side record of issued refresh tokens (hash only), so a
 * refresh token is single-use, rotated on every exchange, and revocable.
 */
@Injectable()
export class AuthRefreshTokenService {
  constructor(
    @InjectRepository(AuthRefreshToken)
    private readonly refreshRepo: Repository<AuthRefreshToken>,
    private readonly authSessionService: AuthSessionService,
  ) {}

  /** Records a newly issued refresh token for its session. */
  async recordIssued(
    token: string,
    userId: string,
    loginKey: string,
    expiresAt?: Date | null,
  ): Promise<void> {
    await this.refreshRepo.insert({
      tokenHash: hashRefreshToken(token),
      userId,
      loginKey,
      issuedAt: new Date(),
      expiresAt:
        expiresAt ?? new Date(Date.now() + REVOKED_SESSION_RETENTION_MS),
      usedAt: null,
    });
  }

  /**
   * Marks a refresh token as used. Throws (and revokes the whole session)
   * when the token was already rotated outside the grace window — a replayed
   * refresh token means it leaked.
   *
   * - `rotated`: first use of a stored token.
   * - `grace`: re-use within {@link REFRESH_TOKEN_REUSE_GRACE_MS} (concurrent tabs).
   * - `legacy`: a signed token issued before tokens were stored, for a session
   *   that has no stored tokens yet; it is adopted once.
   */
  async consume(
    token: string,
    userId: string,
    loginKey: string,
  ): Promise<RefreshTokenConsumeResult> {
    const tokenHash = hashRefreshToken(token);
    const now = new Date();

    const claimed = await this.refreshRepo.update(
      { tokenHash, userId, usedAt: IsNull() },
      { usedAt: now },
    );
    if ((claimed.affected ?? 0) > 0) {
      return 'rotated';
    }

    const existing = await this.refreshRepo.findOne({
      where: { tokenHash },
    });

    if (existing) {
      if (existing.userId !== userId || existing.loginKey !== loginKey) {
        throw new UnauthorizedException('Refresh token expired or invalid');
      }
      const usedAt = existing.usedAt ? new Date(existing.usedAt).getTime() : 0;
      if (usedAt && now.getTime() - usedAt <= REFRESH_TOKEN_REUSE_GRACE_MS) {
        return 'grace';
      }
      await this.authSessionService.revokeSession(userId, loginKey);
      throw new UnauthorizedException(REFRESH_TOKEN_REUSED_MESSAGE);
    }

    // Not stored. Tokens from before this table existed are adopted once,
    // but only while their session has no stored tokens: once a session has
    // rotated, any other unstored token for it is a replay.
    const sessionTokens = await this.refreshRepo.count({
      where: { loginKey },
    });
    if (sessionTokens > 0) {
      await this.authSessionService.revokeSession(userId, loginKey);
      throw new UnauthorizedException(REFRESH_TOKEN_REUSED_MESSAGE);
    }

    try {
      await this.refreshRepo.insert({
        tokenHash,
        userId,
        loginKey,
        issuedAt: now,
        expiresAt: new Date(now.getTime() + REVOKED_SESSION_RETENTION_MS),
        usedAt: now,
      });
    } catch (error) {
      // Two concurrent first uses of the same legacy token: the other request
      // already adopted it, which is the concurrent-tab case.
      const adopted = await this.refreshRepo.findOne({ where: { tokenHash } });
      if (adopted?.userId === userId && adopted.loginKey === loginKey) {
        return 'grace';
      }
      throw error;
    }
    return 'legacy';
  }

  /**
   * Revokes every live session of a user that has stored refresh tokens,
   * except `keepLoginKey` (the session making the request). Used on password
   * change so other devices are signed out.
   */
  async revokeOtherSessions(
    userId: string,
    keepLoginKey?: string | null,
  ): Promise<number> {
    const keep = keepLoginKey?.trim();
    const rows = await this.refreshRepo.find({
      select: ['loginKey'],
      where: {
        userId,
        expiresAt: MoreThan(new Date()),
        ...(keep ? { loginKey: Not(keep) } : {}),
      },
    });
    const loginKeys = [...new Set(rows.map((row) => row.loginKey))];
    for (const loginKey of loginKeys) {
      await this.authSessionService.revokeSession(userId, loginKey);
    }
    return loginKeys.length;
  }
}
