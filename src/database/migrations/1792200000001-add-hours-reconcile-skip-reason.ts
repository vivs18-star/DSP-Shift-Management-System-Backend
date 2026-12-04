import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CRIT-BUG-03: a COMPLETED visit whose deduction kept failing sat at the front
 * of the reconciler's 50-row batch forever, starving every visit behind it.
 * Recording why it was skipped lets the reconciler deprioritise it.
 *
 * Nullable with no backfill: a null reason means "never skipped", which is the
 * correct starting state for every existing row.
 */
export class AddHoursReconcileSkipReason1792200000001 implements MigrationInterface {
  name = 'AddHoursReconcileSkipReason1792200000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      ADD COLUMN IF NOT EXISTS "hours_reconcile_skip_reason" TEXT
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visits"
      DROP COLUMN IF EXISTS "hours_reconcile_skip_reason"
    `);
  }
}
