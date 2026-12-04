import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCareCoordinatorAddressFields1791400000000 implements MigrationInterface {
  name = 'AddCareCoordinatorAddressFields1791400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "care_coordinators"
        ADD COLUMN IF NOT EXISTS "address" character varying(500),
        ADD COLUMN IF NOT EXISTS "city" character varying(100),
        ADD COLUMN IF NOT EXISTS "zip_code" character varying(20),
        ADD COLUMN IF NOT EXISTS "state" character varying(100),
        ADD COLUMN IF NOT EXISTS "county" character varying(100)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "care_coordinators"
        DROP COLUMN IF EXISTS "county",
        DROP COLUMN IF EXISTS "state",
        DROP COLUMN IF EXISTS "zip_code",
        DROP COLUMN IF EXISTS "city",
        DROP COLUMN IF EXISTS "address"
    `);
  }
}
