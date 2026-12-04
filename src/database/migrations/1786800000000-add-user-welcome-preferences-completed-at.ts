import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserWelcomePreferencesCompletedAt1786800000000 implements MigrationInterface {
  name = 'AddUserWelcomePreferencesCompletedAt1786800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "welcome_preferences_completed_at" TIMESTAMPTZ NULL
    `);

    await queryRunner.query(`
      UPDATE "users"
      SET "welcome_preferences_completed_at" = NOW()
      WHERE "welcome_preferences_completed_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN IF EXISTS "welcome_preferences_completed_at"
    `);
  }
}
