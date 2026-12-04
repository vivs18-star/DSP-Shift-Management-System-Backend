import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMileageAllowedToPatients1786500000000 implements MigrationInterface {
  name = 'AddMileageAllowedToPatients1786500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "mileage_allowed" boolean NOT NULL DEFAULT false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "mileage_allowed"
    `);
  }
}
