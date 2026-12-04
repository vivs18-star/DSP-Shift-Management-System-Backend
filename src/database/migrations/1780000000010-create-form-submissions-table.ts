import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFormSubmissionsTable1780000000007 implements MigrationInterface {
  name = 'CreateFormSubmissionsTable1780000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'form_submissions'`,
    );
    if (exists.length > 0) return;

    await queryRunner.query(`
      CREATE TABLE "form_submissions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "template_id" uuid NOT NULL,
        "template_version_id" uuid NOT NULL,
        "entity_type" character varying(40) NOT NULL,
        "entity_id" uuid NOT NULL,
        "data" jsonb NOT NULL,
        "status" character varying(30) NOT NULL DEFAULT 'SUBMITTED',
        "submitted_by" uuid,
        "submitted_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_form_submissions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_form_submissions_org" FOREIGN KEY ("org_id")
          REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_form_submissions_template" FOREIGN KEY ("template_id")
          REFERENCES "form_templates"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_form_submissions_template_version" FOREIGN KEY ("template_version_id")
          REFERENCES "form_template_versions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_form_submissions_submitted_by" FOREIGN KEY ("submitted_by")
          REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_form_submissions_org_id" ON "form_submissions" ("org_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_form_submissions_entity" ON "form_submissions" ("entity_type", "entity_id") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_form_submissions_template_id" ON "form_submissions" ("template_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_form_submissions_deleted_at" ON "form_submissions" ("deleted_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "form_submissions"`);
  }
}
