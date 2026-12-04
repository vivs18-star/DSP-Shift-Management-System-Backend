import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFormTemplateTargetAudience1780000000015 implements MigrationInterface {
  name = 'AddFormTemplateTargetAudience1780000000015';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "form_templates"
      ADD COLUMN IF NOT EXISTS "target_audience" character varying(40) NOT NULL DEFAULT 'USER_ROLES'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_templates_target_audience"
      ON "form_templates" ("target_audience")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_templates_target_entity_ids"
      ON "form_templates" USING GIN ("target_entity_ids")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_form_templates_target_entity_ids"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_form_templates_target_audience"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_templates" DROP COLUMN IF EXISTS "target_audience"`,
    );
  }
}
