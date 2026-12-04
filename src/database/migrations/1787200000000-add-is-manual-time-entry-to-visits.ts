import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddIsManualTimeEntryToVisits1787200000000 implements MigrationInterface {
  name = 'AddIsManualTimeEntryToVisits1787200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      ADD COLUMN IF NOT EXISTS is_manual_time_entry boolean NOT NULL DEFAULT false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      DROP COLUMN IF EXISTS is_manual_time_entry
    `);
  }
}
