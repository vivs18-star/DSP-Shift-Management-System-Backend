import { MigrationInterface, QueryRunner } from 'typeorm';

export class SystemConfigCarePlanOptionCategoryScopedUnique1787000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "system_configs"
        DROP CONSTRAINT IF EXISTS "UQ_system_configs_org_category_label"
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_system_configs_org_category_label_non_option"
        ON "system_configs" ("org_id", "category", "label")
        WHERE "deleted_at" IS NULL
          AND "category" <> 'CARE_PLAN_OPTION'
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_system_configs_org_category_key_label_option"
        ON "system_configs" (
          "org_id",
          "category",
          COALESCE("metadata"->>'categoryKey', 'CHECKLIST'),
          "label"
        )
        WHERE "deleted_at" IS NULL
          AND "category" = 'CARE_PLAN_OPTION'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_system_configs_org_category_key_label_option"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_system_configs_org_category_label_non_option"
    `);

    await queryRunner.query(`
      ALTER TABLE "system_configs"
        ADD CONSTRAINT "UQ_system_configs_org_category_label"
        UNIQUE ("org_id", "category", "label")
    `);
  }
}
