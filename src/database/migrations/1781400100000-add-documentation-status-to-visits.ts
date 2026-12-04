import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDocumentationStatusToVisits1781400100000 implements MigrationInterface {
  name = 'AddDocumentationStatusToVisits1781400100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
      ADD COLUMN documentation_status varchar(20) NOT NULL DEFAULT 'COMPLETE'
    `);
    await queryRunner.query(`
      CREATE INDEX visits_documentation_status_idx
        ON visits (documentation_status)
        WHERE documentation_status = 'INCOMPLETE'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS visits_documentation_status_idx`,
    );
    await queryRunner.query(
      `ALTER TABLE visits DROP COLUMN documentation_status`,
    );
  }
}
