import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A JWT session (identified by its `login_key` claim) that was ended by logout
 * or revoked by the server. Its refresh token can no longer mint access tokens
 * and offline-cache snapshots are refused for it.
 */
@Entity({ name: 'auth_revoked_sessions' })
export class AuthRevokedSession {
  @PrimaryColumn({ type: 'text', name: 'login_key' })
  loginKey: string;

  @Index('IDX_auth_revoked_sessions_user')
  @Column('uuid', { name: 'user_id' })
  userId: string;

  @Column({
    type: 'timestamptz',
    name: 'revoked_at',
    default: () => 'now()',
  })
  revokedAt: Date;

  /** After this the refresh token is expired anyway; row may be pruned. */
  @Column({ type: 'timestamptz', name: 'expires_at', nullable: true })
  expiresAt: Date | null;
}
