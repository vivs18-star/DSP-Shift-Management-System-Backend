import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserComplianceTables1780600000000 implements MigrationInterface {
  name = 'CreateUserComplianceTables1780600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_certification_licenses" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "dsp_user_id" uuid NOT NULL,
        "submission_date" date NOT NULL,
        "description" text NOT NULL,
        "supporting_file_id" uuid,
        "expiration_date" date NOT NULL,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_user_certification_licenses" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_certification_licenses_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_certification_licenses_dsp" FOREIGN KEY ("dsp_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_certification_licenses_file" FOREIGN KEY ("supporting_file_id") REFERENCES "files"("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_user_certification_licenses_dates" CHECK ("expiration_date" >= "submission_date")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_continuing_education" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "dsp_user_id" uuid NOT NULL,
        "submission_date" date NOT NULL,
        "description" text NOT NULL,
        "hours" numeric(6,2) NOT NULL DEFAULT 0,
        "supporting_file_id" uuid,
        "expiration_date" date NOT NULL,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_user_continuing_education" PRIMARY KEY ("id"),
        CONSTRAINT "FK_user_continuing_education_org" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_continuing_education_dsp" FOREIGN KEY ("dsp_user_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_continuing_education_file" FOREIGN KEY ("supporting_file_id") REFERENCES "files"("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_user_continuing_education_dates" CHECK ("expiration_date" >= "submission_date"),
        CONSTRAINT "CHK_user_continuing_education_hours" CHECK ("hours" >= 0)
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_certification_licenses_org_dsp" ON "user_certification_licenses" ("org_id", "dsp_user_id") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_certification_licenses_org_expiration" ON "user_certification_licenses" ("org_id", "expiration_date") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_continuing_education_org_expiration" ON "user_continuing_education" ("org_id", "expiration_date") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_user_continuing_education_org_dsp_active" ON "user_continuing_education" ("org_id", "dsp_user_id") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_user_continuing_education_org_dsp_active"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_user_continuing_education_org_expiration"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_user_certification_licenses_org_expiration"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_user_certification_licenses_org_dsp"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "user_continuing_education"`);
    await queryRunner.query(
      `DROP TABLE IF EXISTS "user_certification_licenses"`,
    );
  }
}
