import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSavedReports1791900000000 implements MigrationInterface {
  name = 'CreateSavedReports1791900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "report_folders" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" varchar(100) NOT NULL,
        "sort_order" int NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by" uuid NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_report_folders_org_active"
      ON "report_folders" ("org_id", "is_active")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "saved_reports" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "folder_id" uuid NOT NULL,
        "name" varchar(150) NOT NULL,
        "definition" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "show_on_dashboard" boolean NOT NULL DEFAULT false,
        "dashboard_column_keys" text[] NOT NULL DEFAULT '{}',
        "created_by" uuid NULL,
        "updated_by" uuid NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "FK_saved_reports_folder"
          FOREIGN KEY ("folder_id") REFERENCES "report_folders"("id")
          ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_saved_reports_org_folder"
      ON "saved_reports" ("org_id", "folder_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_saved_reports_org_dashboard"
      ON "saved_reports" ("org_id", "show_on_dashboard")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "saved_report_shares" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "report_id" uuid NOT NULL,
        "target_type" varchar(16) NOT NULL,
        "target_id" uuid NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "FK_saved_report_shares_report"
          FOREIGN KEY ("report_id") REFERENCES "saved_reports"("id")
          ON DELETE CASCADE,
        CONSTRAINT "UQ_saved_report_shares_target"
          UNIQUE ("report_id", "target_type", "target_id")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_saved_report_shares_target"
      ON "saved_report_shares" ("target_type", "target_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_saved_report_shares_target"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "saved_report_shares"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_saved_reports_org_dashboard"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_saved_reports_org_folder"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "saved_reports"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_report_folders_org_active"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "report_folders"`);
  }
}
