import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMileageFieldsToVisits1786500000001 implements MigrationInterface {
  name = 'AddMileageFieldsToVisits1786500000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_amount" decimal(8,2) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_destinations" text NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_supported_need" text NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_review_status" varchar(20) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_reviewed_by" uuid NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_reviewed_at" timestamptz NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "mileage_rejection_reason" text NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_rejection_reason"
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_reviewed_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_reviewed_by"
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_review_status"
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_supported_need"
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_destinations"
    `);
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "mileage_amount"
    `);
  }
}
