import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CRIT-BUG-01: two workers could each insert a CLOCK_IN_DEDUCT for one visit,
 * charging the client twice. The atomic claim in applyClockInDeduction is the
 * primary fix; this partial unique index is the backstop for any path that
 * bypasses it.
 *
 * The index is scoped to *active* main-balance debits. Reversals stamp
 * reversed_at instead of deleting, which releases the slot so a legitimate
 * revert and re-complete cycle still works. Without that scoping the index
 * would reject the refund row (also written as CLOCK_IN_DEDUCT, with a positive
 * delta) and then reject re-completion after a revert.
 */
export class AddClockInDeductionUniqueness1792200000000 implements MigrationInterface {
  name = 'AddClockInDeductionUniqueness1792200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "patient_hours_adjustments"
      ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMP WITH TIME ZONE
    `);

    // Backfill: any debit that already has a matching credit for the same visit
    // was reversed before this column existed. Stamping it frees its slot.
    await queryRunner.query(`
      UPDATE "patient_hours_adjustments" d
         SET "reversed_at" = r."created_at"
        FROM "patient_hours_adjustments" r
       WHERE d."visit_id" = r."visit_id"
         AND d."adjustment_type" = 'CLOCK_IN_DEDUCT'
         AND d."pool_key" IS NULL
         AND d."hours_delta" < 0
         AND r."adjustment_type" = 'CLOCK_IN_DEDUCT'
         AND r."pool_key" IS NULL
         AND r."hours_delta" > 0
         AND r."created_at" > d."created_at"
         AND d."reversed_at" IS NULL
    `);

    // Same treatment for pool rows, whose reversals are typed CLOCK_IN_REFUND.
    await queryRunner.query(`
      UPDATE "patient_hours_adjustments" d
         SET "reversed_at" = r."created_at"
        FROM "patient_hours_adjustments" r
       WHERE d."visit_id" = r."visit_id"
         AND d."pool_key" IS NOT NULL
         AND d."pool_key" = r."pool_key"
         AND d."adjustment_type" = 'CLOCK_IN_DEDUCT'
         AND d."hours_delta" < 0
         AND r."adjustment_type" = 'CLOCK_IN_REFUND'
         AND r."created_at" > d."created_at"
         AND d."reversed_at" IS NULL
    `);

    // Whatever still duplicates is a genuine double-charge from CRIT-BUG-01.
    // Fail loudly rather than silently picking a winner: the client's balance
    // is wrong and needs a reviewed remediation, not a migration side effect.
    const duplicates = await queryRunner.query(`
      SELECT "visit_id", count(*)::int AS n
        FROM "patient_hours_adjustments"
       WHERE "adjustment_type" = 'CLOCK_IN_DEDUCT'
         AND "pool_key" IS NULL
         AND "hours_delta" < 0
         AND "reversed_at" IS NULL
       GROUP BY "visit_id"
      HAVING count(*) > 1
    `);

    if (duplicates.length > 0) {
      const visits = duplicates
        .map(
          (row: { visit_id: string; n: number }) =>
            `${row.visit_id} (x${row.n})`,
        )
        .join(', ');
      throw new Error(
        `Cannot create the clock-in deduction unique index: ${duplicates.length} ` +
          `visit(s) still carry more than one active deduction. These are real ` +
          `double-charges and need balance remediation before this migration can ` +
          `run. Affected visits: ${visits}`,
      );
    }

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_patient_hours_adjustments_active_deduct"
      ON "patient_hours_adjustments" ("visit_id")
      WHERE "adjustment_type" = 'CLOCK_IN_DEDUCT'
        AND "pool_key" IS NULL
        AND "hours_delta" < 0
        AND "reversed_at" IS NULL
        AND "visit_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_patient_hours_adjustments_active_deduct"
    `);
    await queryRunner.query(`
      ALTER TABLE "patient_hours_adjustments" DROP COLUMN IF EXISTS "reversed_at"
    `);
  }
}
