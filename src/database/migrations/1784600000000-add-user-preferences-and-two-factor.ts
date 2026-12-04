import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserPreferencesAndTwoFactor1784600000000 implements MigrationInterface {
  name = 'AddUserPreferencesAndTwoFactor1784600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "login_otp_token" varchar NULL,
        ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_notification_preferences" (
        "user_id" uuid NOT NULL,
        "shift_reminders" boolean NOT NULL DEFAULT true,
        "messages" boolean NOT NULL DEFAULT true,
        "action_center" boolean NOT NULL DEFAULT true,
        "forms" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_notification_preferences" PRIMARY KEY ("user_id"),
        CONSTRAINT "FK_user_notification_preferences_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "user_notification_preferences"`,
    );
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN IF EXISTS "two_factor_enabled",
        DROP COLUMN IF EXISTS "login_otp_token"
    `);
  }
}
