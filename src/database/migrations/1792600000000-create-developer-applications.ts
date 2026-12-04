import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDeveloperApplications1792600000000 implements MigrationInterface {
  name = 'CreateDeveloperApplications1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "developer_applications" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" varchar(120) NOT NULL,
        "description" varchar(500) NULL,
        "product" varchar(32) NOT NULL DEFAULT 'rivergrand',
        "status" varchar(16) NOT NULL DEFAULT 'ACTIVE',
        "created_by" uuid NULL,
        "updated_by" uuid NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_developer_applications_org_status"
      ON "developer_applications" ("org_id", "status")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "developer_application_credentials" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "application_id" uuid NOT NULL,
        "org_id" uuid NOT NULL,
        "environment" varchar(16) NOT NULL DEFAULT 'sandbox',
        "key_prefix" varchar(64) NOT NULL,
        "secret_hash" varchar(64) NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'ACTIVE',
        "revoked_reason" varchar(16) NULL,
        "revoked_at" TIMESTAMP WITH TIME ZONE NULL,
        "revoked_by" uuid NULL,
        "last_used_at" TIMESTAMP WITH TIME ZONE NULL,
        "created_by" uuid NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_developer_application_credentials_key_prefix"
          UNIQUE ("key_prefix"),
        CONSTRAINT "FK_developer_application_credentials_application"
          FOREIGN KEY ("application_id") REFERENCES "developer_applications"("id")
          ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_developer_application_credentials_app_env_status"
      ON "developer_application_credentials" ("application_id", "environment", "status")
    `);
    // One active credential set per application and environment.
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_developer_application_credentials_one_active"
      ON "developer_application_credentials" ("application_id", "environment")
      WHERE "status" = 'ACTIVE'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_developer_application_credentials_one_active"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_developer_application_credentials_app_env_status"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "developer_application_credentials"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_developer_applications_org_status"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "developer_applications"`);
  }
}
