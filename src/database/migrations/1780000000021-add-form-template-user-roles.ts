import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFormTemplateUserRoles1780000000014 implements MigrationInterface {
  name = 'AddFormTemplateUserRoles1780000000014';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "form_templates"
      ADD COLUMN IF NOT EXISTS "user_roles" uuid[] NOT NULL DEFAULT '{}'
    `);

    await queryRunner.query(`
      ALTER TABLE "form_templates"
      ALTER COLUMN "entity_scope" DROP NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "form_submissions"
      ALTER COLUMN "entity_type" DROP NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_form_templates_user_roles"
      ON "form_templates" USING GIN ("user_roles")
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "form_templates"
      SET "entity_scope" = 'DSP'
      WHERE "entity_scope" IS NULL
    `);
    await queryRunner.query(`
      UPDATE "form_submissions"
      SET "entity_type" = 'DSP'
      WHERE "entity_type" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "form_submissions"
      ALTER COLUMN "entity_type" SET NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "form_templates"
      ALTER COLUMN "entity_scope" SET NOT NULL
    `);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_form_templates_user_roles"`,
    );
    await queryRunner.query(`
      ALTER TABLE "form_templates"
      DROP COLUMN IF EXISTS "user_roles"
    `);
  }
}
