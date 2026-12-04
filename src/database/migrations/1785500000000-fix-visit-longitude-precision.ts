import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixVisitLongitudePrecision1785500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // numeric(10,8) only holds 2 integer digits, so any longitude outside
    // -100..100 (all of the US west of ~99W) failed with "numeric field overflow".
    await queryRunner.query(`
      ALTER TABLE visits
        ALTER COLUMN longitude TYPE DECIMAL(11,8)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        ALTER COLUMN longitude TYPE DECIMAL(10,8)
    `);
  }
}
