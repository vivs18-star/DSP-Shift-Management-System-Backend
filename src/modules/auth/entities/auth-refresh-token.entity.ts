import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * MED-SEC-01: one row per refresh token the server has issued. Only the
 * SHA-256 hash of the token is stored. A token can be exchanged once
 * (`used_at` is set when it is rotated); presenting it again after the short
 * concurrency grace window is treated as theft and revokes the whole session.
 */
@Entity({ name: 'auth_refresh_tokens' })
export class AuthRefreshToken {
  /** Hex SHA-256 of the full refresh JWT. */
  @PrimaryColumn({ type: 'varchar', length: 64, name: 'token_hash' })
  tokenHash: string;

  /** The session (`login_key` claim) the token belongs to. */
  @Index('IDX_auth_refresh_tokens_login_key')
  @Column({ type: 'text', name: 'login_key' })
  loginKey: string;

  @Index('IDX_auth_refresh_tokens_user')
  @Column('uuid', { name: 'user_id' })
  userId: string;

  @Column({
    type: 'timestamptz',
    name: 'issued_at',
    default: () => 'now()',
  })
  issuedAt: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;

  /** Set when the token was exchanged for a new pair. */
  @Column({ type: 'timestamptz', name: 'used_at', nullable: true })
  usedAt: Date | null;
}
