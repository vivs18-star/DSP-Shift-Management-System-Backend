import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Structured timing for care plan items (Ticket 2.6).
 *
 * Additive only:
 * - shift_care_plan_items gains interval_days (required for EVERY_X_DAYS)
 *   and day_of_week (optional for WEEKLY, 0 = Sunday … 6 = Saturday), plus a
 *   CHECK constraint for them, created only when it does not exist yet.
 * - patients.care_plan_labels is NOT rewritten. Items that still carry only
 *   the deprecated free-text `frequency` ("every N days", "at shift start",
 *   "at shift end") get their structured timing derived when read
 *   (see applyLegacyCarePlanTiming) and written when the checklist is next
 *   saved.
 */
export class AddStructuredCarePlanTiming1792600000000
  implements MigrationInterface
{
  name = 'AddStructuredCarePlanTiming1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_items"
      ADD COLUMN IF NOT EXISTS "interval_days" INT NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_items"
      ADD COLUMN IF NOT EXISTS "day_of_week" SMALLINT NULL
    `);
    // NOT VALID: the constraint is enforced for every row written from now
    // on, but existing rows are not scanned. That keeps the ACCESS EXCLUSIVE
    // lock short during the container's start-up migration and cannot fail
    // on historical rows (issue #1271). Rows that existed before this
    // migration have both new columns NULL, so they need no validation.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'shift_care_plan_items_timing_params_chk'
            AND conrelid = 'shift_care_plan_items'::regclass
        ) THEN
          ALTER TABLE "shift_care_plan_items"
          ADD CONSTRAINT "shift_care_plan_items_timing_params_chk" CHECK (
            (frequency_kind <> 'EVERY_X_DAYS' OR (interval_days IS NOT NULL AND interval_days >= 1))
            AND (interval_days IS NULL OR interval_days >= 1)
            AND (day_of_week IS NULL OR (day_of_week >= 0 AND day_of_week <= 6))
          ) NOT VALID;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_items"
      DROP CONSTRAINT IF EXISTS "shift_care_plan_items_timing_params_chk"
    `);
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_items"
      DROP COLUMN IF EXISTS "day_of_week"
    `);
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_items"
      DROP COLUMN IF EXISTS "interval_days"
    `);
  }
}
