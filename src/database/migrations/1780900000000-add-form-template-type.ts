import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFormTemplateType1780900000000 implements MigrationInterface {
  name = 'AddFormTemplateType1780900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "form_templates"
      ADD COLUMN IF NOT EXISTS "template_type" character varying(40) NOT NULL DEFAULT 'GENERIC_FORM'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_templates_template_type"
      ON "form_templates" ("template_type")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_form_templates_template_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_templates" DROP COLUMN IF EXISTS "template_type"`,
    );
  }
}
