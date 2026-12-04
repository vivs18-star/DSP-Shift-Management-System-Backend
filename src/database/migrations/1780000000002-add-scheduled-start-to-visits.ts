import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddScheduledStartToVisits1780000000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        ADD COLUMN IF NOT EXISTS scheduled_start_at TIMESTAMP
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        DROP COLUMN IF EXISTS scheduled_start_at
    `);
  }
}
