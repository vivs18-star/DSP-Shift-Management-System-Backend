import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserStateCounties1787500000000 implements MigrationInterface {
  name = 'AddUserStateCounties1787500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "state_counties" jsonb
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      ALTER COLUMN "state" TYPE text USING "state"::text
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      ALTER COLUMN "county" TYPE text USING "county"::text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "state_counties"
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      ALTER COLUMN "state" TYPE varchar(100) USING LEFT("state", 100)
    `);

    await queryRunner.query(`
      ALTER TABLE "users"
      ALTER COLUMN "county" TYPE varchar(100) USING LEFT("county", 100)
    `);
  }
}
