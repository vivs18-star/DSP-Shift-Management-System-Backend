import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Care Support Category "One Summary for Entire Section" (issue #1130).
 *
 * - one_summary_categories: category keys that had the flag enabled when the
 *   shift snapshot was created (copied from CARE_PLAN_CATEGORY metadata, so a
 *   later settings change does not alter shifts already in progress).
 * - section_summaries: per-category section summary text written by the DSP,
 *   keyed by category key.
 *
 * The flag itself lives in system_configs.metadata (jsonb) and needs no DDL;
 * missing values read as false.
 */
export class AddSectionSummariesToShiftCarePlanSnapshots1792600000000
  implements MigrationInterface
{
  name = 'AddSectionSummariesToShiftCarePlanSnapshots1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_snapshots"
      ADD COLUMN IF NOT EXISTS "one_summary_categories" JSONB NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_snapshots"
      ADD COLUMN IF NOT EXISTS "section_summaries" JSONB NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_snapshots"
      DROP COLUMN IF EXISTS "section_summaries"
    `);
    await queryRunner.query(`
      ALTER TABLE "shift_care_plan_snapshots"
      DROP COLUMN IF EXISTS "one_summary_categories"
    `);
  }
}
