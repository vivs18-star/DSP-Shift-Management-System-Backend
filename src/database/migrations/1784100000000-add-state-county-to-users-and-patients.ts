import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStateCountyToUsersAndPatients1784100000000 implements MigrationInterface {
  name = 'AddStateCountyToUsersAndPatients1784100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "state" varchar(100),
      ADD COLUMN IF NOT EXISTS "county" varchar(100)
    `);

    await queryRunner.query(`
      ALTER TABLE "patients"
      ADD COLUMN IF NOT EXISTS "county" varchar(100)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patients"
      DROP COLUMN IF EXISTS "county"
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "state",
      DROP COLUMN IF EXISTS "county"
    `);
  }
}
