import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSchoolToPatients1785900000000 implements MigrationInterface {
  name = 'AddSchoolToPatients1785900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "school" varchar(150)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "school"
    `);
  }
}
