import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOtpVerificationAttemptTracking1792200000000 implements MigrationInterface {
  name = 'AddOtpVerificationAttemptTracking1792200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "reset_otp_failed_attempts" integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "reset_otp_lock_until" TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS "login_otp_failed_attempts" integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "login_otp_lock_until" TIMESTAMPTZ NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "login_otp_lock_until",
      DROP COLUMN IF EXISTS "login_otp_failed_attempts",
      DROP COLUMN IF EXISTS "reset_otp_lock_until",
      DROP COLUMN IF EXISTS "reset_otp_failed_attempts"
    `);
  }
}
