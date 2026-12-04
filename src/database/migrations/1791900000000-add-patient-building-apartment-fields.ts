import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPatientBuildingApartmentFields1791900000000 implements MigrationInterface {
  name = 'AddPatientBuildingApartmentFields1791900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
        ADD COLUMN IF NOT EXISTS "building_number" character varying(50),
        ADD COLUMN IF NOT EXISTS "apartment_number" character varying(50)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
        DROP COLUMN IF EXISTS "apartment_number",
        DROP COLUMN IF EXISTS "building_number"
    `);
  }
}
