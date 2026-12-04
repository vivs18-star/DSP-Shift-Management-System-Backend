import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserDisplayPreferences1786200000000 implements MigrationInterface {
  name = 'AddUserDisplayPreferences1786200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "preferred_timezone" varchar NULL,
        ADD COLUMN IF NOT EXISTS "ui_scale_desktop" smallint NULL,
        ADD COLUMN IF NOT EXISTS "ui_scale_mobile" smallint NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN IF EXISTS "ui_scale_mobile",
        DROP COLUMN IF EXISTS "ui_scale_desktop",
        DROP COLUMN IF EXISTS "preferred_timezone"
    `);
  }
}
