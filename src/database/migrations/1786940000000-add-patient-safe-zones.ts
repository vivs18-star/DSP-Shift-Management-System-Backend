import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPatientSafeZones1786940000000 implements MigrationInterface {
  name = 'AddPatientSafeZones1786940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "safe_zones" jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "safe_zones"
    `);
  }
}
