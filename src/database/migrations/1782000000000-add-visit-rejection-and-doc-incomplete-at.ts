import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVisitRejectionAndDocIncompleteAt1782000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS rejected_by UUID,
        ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
        ADD COLUMN IF NOT EXISTS documentation_incomplete_at TIMESTAMP
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visits
        DROP COLUMN IF EXISTS documentation_incomplete_at,
        DROP COLUMN IF EXISTS rejection_reason,
        DROP COLUMN IF EXISTS rejected_by,
        DROP COLUMN IF EXISTS rejected_at
    `);
  }
}
