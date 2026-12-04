import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CRIT-SEC-04: Organization delete is soft-delete via deleted_at.
 */
export class OrganizationSoftDeleteCritSec041792300000000 implements MigrationInterface {
  name = 'OrganizationSoftDeleteCritSec041792300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "organizations"
      ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP WITH TIME ZONE
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "organizations"
      DROP COLUMN IF EXISTS "deleted_at"
    `);
  }
}
