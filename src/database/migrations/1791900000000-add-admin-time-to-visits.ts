import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAdminTimeToVisits1791900000000 implements MigrationInterface {
  name = 'AddAdminTimeToVisits1791900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      ADD COLUMN IF NOT EXISTS is_admin_only boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      ALTER TABLE visits
      ADD COLUMN IF NOT EXISTS admin_time_reason text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      DROP COLUMN IF EXISTS admin_time_reason
    `);
    await queryRunner.query(`
      ALTER TABLE visits
      DROP COLUMN IF EXISTS is_admin_only
    `);
  }
}
