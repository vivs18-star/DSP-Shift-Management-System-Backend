import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExpresDisplayOnBilling1791100000000 implements MigrationInterface {
  name = 'AddExpresDisplayOnBilling1791100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "eXPRES_templates"
      ADD COLUMN IF NOT EXISTS "display_on_billing" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_eXPRES_templates_org_display_on_billing"
      ON "eXPRES_templates" ("org_id", "display_on_billing")
      WHERE "deleted_at" IS NULL AND "display_on_billing" = true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_eXPRES_templates_org_display_on_billing"
    `);
    await queryRunner.query(`
      ALTER TABLE "eXPRES_templates"
      DROP COLUMN IF EXISTS "display_on_billing"
    `);
  }
}
