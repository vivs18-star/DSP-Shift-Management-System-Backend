import { MigrationInterface, QueryRunner } from 'typeorm';

export class MedicationSupportSignature1786500000005 implements MigrationInterface {
  name = 'MedicationSupportSignature1786500000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      ALTER COLUMN "signer_phone" DROP NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      ALTER COLUMN "signer_phone" SET DEFAULT ''
    `);
    await queryRunner.query(`
      UPDATE "medication_log_entries"
      SET "signer_phone" = ''
      WHERE "signer_phone" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      ADD COLUMN IF NOT EXISTS "signature" text NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      ADD COLUMN IF NOT EXISTS "is_sign_off" boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      ALTER TABLE "medication_log_photos"
      ALTER COLUMN "uploaded_by_phone" DROP NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "medication_log_photos"
      ALTER COLUMN "uploaded_by_phone" SET DEFAULT ''
    `);
    await queryRunner.query(`
      UPDATE "medication_log_photos"
      SET "uploaded_by_phone" = ''
      WHERE "uploaded_by_phone" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      DROP COLUMN IF EXISTS "is_sign_off"
    `);
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      DROP COLUMN IF EXISTS "signature"
    `);
    await queryRunner.query(`
      ALTER TABLE "medication_log_entries"
      ALTER COLUMN "signer_phone" SET NOT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "medication_log_photos"
      ALTER COLUMN "uploaded_by_phone" SET NOT NULL
    `);
  }
}
