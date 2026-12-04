import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEmergencyPlans1791500000000 implements MigrationInterface {
  name = 'CreateEmergencyPlans1791500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "emergency_plans" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "name" character varying(255) NOT NULL,
        "scope" character varying(20) NOT NULL DEFAULT 'GLOBAL',
        "client_ids" uuid[] NOT NULL DEFAULT '{}',
        "source_type" character varying(20) NOT NULL,
        "template_id" uuid,
        "form_submission_id" uuid,
        "file_id" uuid,
        "created_by" uuid,
        "updated_by" uuid,
        "deleted_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "PK_emergency_plans" PRIMARY KEY ("id"),
        CONSTRAINT "FK_emergency_plans_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_emergency_plans_template"
          FOREIGN KEY ("template_id") REFERENCES "form_templates"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_emergency_plans_submission"
          FOREIGN KEY ("form_submission_id") REFERENCES "form_submissions"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_emergency_plans_file"
          FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_emergency_plans_created_by"
          FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_emergency_plans_org"
      ON "emergency_plans" ("org_id")
      WHERE "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_emergency_plans_org_scope"
      ON "emergency_plans" ("org_id", "scope")
      WHERE "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "shift_emergency_reports" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "visit_id" uuid NOT NULL,
        "client_id" uuid,
        "dsp_id" uuid,
        "what_happened" text NOT NULL,
        "created_by" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shift_emergency_reports" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shift_emergency_reports_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_shift_emergency_reports_visit"
          FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_shift_emergency_reports_client"
          FOREIGN KEY ("client_id") REFERENCES "patients"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_shift_emergency_reports_dsp"
          FOREIGN KEY ("dsp_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_shift_emergency_reports_created_by"
          FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_shift_emergency_reports_org_visit"
      ON "shift_emergency_reports" ("org_id", "visit_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_shift_emergency_reports_org_visit"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "shift_emergency_reports"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_emergency_plans_org_scope"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_emergency_plans_org"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "emergency_plans"`);
  }
}
