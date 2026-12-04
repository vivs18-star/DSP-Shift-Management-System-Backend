import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * MED-SEC-01: refresh tokens are stored (as a SHA-256 hash), rotated on use
 * and revoked on logout / password change. A token presented again after it
 * was rotated revokes its session.
 */
export class CreateAuthRefreshTokens1792900000000 implements MigrationInterface {
  name = 'CreateAuthRefreshTokens1792900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "auth_refresh_tokens" (
        "token_hash" character varying(64) NOT NULL,
        "login_key" text NOT NULL,
        "user_id" uuid NOT NULL,
        "issued_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "used_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_auth_refresh_tokens" PRIMARY KEY ("token_hash"),
        CONSTRAINT "FK_auth_refresh_tokens_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_auth_refresh_tokens_login_key"
      ON "auth_refresh_tokens" ("login_key")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_auth_refresh_tokens_user"
      ON "auth_refresh_tokens" ("user_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_auth_refresh_tokens_user"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_auth_refresh_tokens_login_key"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_refresh_tokens"`);
  }
}
