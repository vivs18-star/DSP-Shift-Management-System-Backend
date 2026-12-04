import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFormTemplateVersionsTable1780000000006 implements MigrationInterface {
  name = 'CreateFormTemplateVersionsTable1780000000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const exists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'form_template_versions'`,
    );
    if (exists.length > 0) return;

    await queryRunner.query(`
      CREATE TABLE "form_template_versions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "template_id" uuid NOT NULL,
        "version" integer NOT NULL,
        "schema" jsonb NOT NULL,
        "published_by" uuid,
        "published_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_form_template_versions" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_form_template_versions_template_version" UNIQUE ("template_id", "version"),
        CONSTRAINT "FK_form_template_versions_template" FOREIGN KEY ("template_id")
          REFERENCES "form_templates"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_form_template_versions_published_by" FOREIGN KEY ("published_by")
          REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_form_template_versions_template_id" ON "form_template_versions" ("template_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "form_template_versions"`);
  }
}
