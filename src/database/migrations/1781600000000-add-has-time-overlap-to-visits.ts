import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHasTimeOverlapToVisits1781600000000 implements MigrationInterface {
  name = 'AddHasTimeOverlapToVisits1781600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      ADD COLUMN has_time_overlap BOOLEAN NOT NULL DEFAULT false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE visits DROP COLUMN has_time_overlap`);
  }
}
