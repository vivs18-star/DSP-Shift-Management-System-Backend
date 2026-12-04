import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Developer Portal auth (#836): separate portal accounts linked to one
 * organization, plus an audit trail for privileged portal actions.
 */
export class CreateDeveloperPortalAuth1792600000000 implements MigrationInterface {
  name = 'CreateDeveloperPortalAuth1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "portal_users" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "email" varchar(255) NOT NULL,
        "password_hash" varchar(255) NOT NULL,
        "first_name" varchar(100) NULL,
        "last_name" varchar(100) NULL,
        "role" varchar(40) NOT NULL DEFAULT 'DEVELOPER',
        "status" varchar(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
        "org_id" uuid NULL,
        "status_changed_by" uuid NULL,
        "status_changed_at" TIMESTAMP NULL,
        "last_login_at" TIMESTAMP NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "FK_portal_users_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
          ON DELETE SET NULL,
        CONSTRAINT "CHK_portal_users_role"
          CHECK ("role" IN ('DEVELOPER', 'TENANT_DEVELOPER_ADMIN', 'ALTIS_SYSTEM_ADMIN')),
        CONSTRAINT "CHK_portal_users_status"
          CHECK ("status" IN ('PENDING_APPROVAL', 'ENABLED', 'DISABLED')),
        CONSTRAINT "CHK_portal_users_external_org"
          CHECK ("role" = 'ALTIS_SYSTEM_ADMIN' OR "org_id" IS NOT NULL OR "status" <> 'ENABLED')
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_portal_users_email"
      ON "portal_users" ("email")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_portal_users_org_status"
      ON "portal_users" ("org_id", "status")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "portal_audit_logs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "actor_portal_user_id" uuid NOT NULL,
        "actor_role" varchar(40) NOT NULL,
        "actor_org_id" uuid NULL,
        "action" varchar(80) NOT NULL,
        "target_org_id" uuid NULL,
        "target_portal_user_id" uuid NULL,
        "cross_org" boolean NOT NULL DEFAULT false,
        "details" jsonb NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_portal_audit_logs_target_org_created"
      ON "portal_audit_logs" ("target_org_id", "created_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_portal_audit_logs_target_org_created"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "portal_audit_logs"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_portal_users_org_status"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_portal_users_email"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "portal_users"`);
  }
}
