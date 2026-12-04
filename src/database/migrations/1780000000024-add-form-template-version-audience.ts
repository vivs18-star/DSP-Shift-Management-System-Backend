import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFormTemplateVersionAudience1780000000016 implements MigrationInterface {
  name = 'AddFormTemplateVersionAudience1780000000016';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "form_template_versions"
      ADD COLUMN IF NOT EXISTS "target_audience" character varying(40) NOT NULL DEFAULT 'USER_ROLES'
    `);
    await queryRunner.query(`
      ALTER TABLE "form_template_versions"
      ADD COLUMN IF NOT EXISTS "target_all_entities" boolean NOT NULL DEFAULT true
    `);
    await queryRunner.query(`
      ALTER TABLE "form_template_versions"
      ADD COLUMN IF NOT EXISTS "target_entity_ids" uuid[] NOT NULL DEFAULT '{}'::uuid[]
    `);
    await queryRunner.query(`
      ALTER TABLE "form_template_versions"
      ADD COLUMN IF NOT EXISTS "user_roles" uuid[] NOT NULL DEFAULT '{}'::uuid[]
    `);
    await queryRunner.query(`
      UPDATE "form_template_versions" v
      SET
        "target_audience" = COALESCE(t."target_audience", 'USER_ROLES'),
        "target_all_entities" = COALESCE(t."target_all_entities", true),
        "target_entity_ids" = COALESCE(t."target_entity_ids", '{}'::uuid[]),
        "user_roles" = COALESCE(t."user_roles", '{}'::uuid[])
      FROM "form_templates" t
      WHERE v."template_id" = t."id"
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_template_versions_target_audience"
      ON "form_template_versions" ("target_audience")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_template_versions_target_entity_ids"
      ON "form_template_versions" USING GIN ("target_entity_ids")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_template_versions_user_roles"
      ON "form_template_versions" USING GIN ("user_roles")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_form_template_versions_user_roles"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_form_template_versions_target_entity_ids"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_form_template_versions_target_audience"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "user_roles"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "target_entity_ids"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "target_all_entities"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_template_versions" DROP COLUMN IF EXISTS "target_audience"`,
    );
  }
}
