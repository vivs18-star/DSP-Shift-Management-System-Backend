import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddGeoFieldsToPatients1780000000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE patients
        ADD COLUMN IF NOT EXISTS patient_latitude  DECIMAL(10,8),
        ADD COLUMN IF NOT EXISTS patient_longitude DECIMAL(11,8)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE patients
        DROP COLUMN IF EXISTS patient_latitude,
        DROP COLUMN IF EXISTS patient_longitude
    `);
  }
}
