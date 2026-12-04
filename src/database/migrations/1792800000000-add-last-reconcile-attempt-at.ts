import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * MED-BUG-03: the stuck-hours reconciler retried the same failed visits every
 * hour. Recording when each visit was last attempted lets it page through all
 * failures, oldest attempt first.
 *
 * Nullable with no backfill: null means "never attempted", which sorts first.
 */
export class AddLastReconcileAttemptAt1792800000000 implements MigrationInterface {
  name = 'AddLastReconcileAttemptAt1792800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "last_reconcile_attempt_at" TIMESTAMP
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "last_reconcile_attempt_at"
    `);
  }
}
