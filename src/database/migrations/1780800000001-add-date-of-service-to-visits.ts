import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDateOfServiceToVisits1780800000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        ADD COLUMN IF NOT EXISTS date_of_service DATE
    `);

    await queryRunner.query(`
      UPDATE visits
      SET date_of_service = scheduled_start_at::date
      WHERE scheduled_start_at IS NOT NULL
        AND date_of_service IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        DROP COLUMN IF EXISTS date_of_service
    `);
  }
}
