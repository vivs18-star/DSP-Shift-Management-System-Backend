import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RG-MOB-06: logout revokes the session (JWT login_key) so its refresh token
 * cannot mint new access tokens and the offline cache endpoint refuses it.
 */
export class CreateAuthRevokedSessions1792600000001
  implements MigrationInterface
{
  name = 'CreateAuthRevokedSessions1792600000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "auth_revoked_sessions" (
        "login_key" text NOT NULL,
        "user_id" uuid NOT NULL,
        "revoked_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expires_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_auth_revoked_sessions" PRIMARY KEY ("login_key"),
        CONSTRAINT "FK_auth_revoked_sessions_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_auth_revoked_sessions_user"
      ON "auth_revoked_sessions" ("user_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_auth_revoked_sessions_user"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "auth_revoked_sessions"`);
  }
}
