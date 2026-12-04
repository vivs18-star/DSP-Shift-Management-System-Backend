import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * carePlanLabels items previously had shape:
 *   { label: string; actionable?: boolean; frequency?: string }
 *
 * After this migration, every item also has:
 *   - id: uuid (stable identifier; survives label rename)
 *   - frequencyKind, intervalHours?, timesPerDay?, commentRequired
 *
 * Legacy `frequency` string is kept for one release grace period.
 */
export class AddCarePlanLabelIdAndFrequency1781400000000 implements MigrationInterface {
  name = 'AddCarePlanLabelIdAndFrequency1781400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);

    await queryRunner.query(`
      UPDATE patients
      SET care_plan_labels = (
        SELECT jsonb_agg(
          (CASE WHEN (elem ? 'id') THEN elem
                ELSE elem || jsonb_build_object('id', gen_random_uuid())
           END)
          ||
          (CASE
             WHEN (elem ? 'frequencyKind') THEN '{}'::jsonb
             WHEN (elem ->> 'frequency') ILIKE 'daily'         THEN jsonb_build_object('frequencyKind', 'DAILY')
             WHEN (elem ->> 'frequency') ILIKE 'weekly'        THEN jsonb_build_object('frequencyKind', 'WEEKLY')
             WHEN (elem ->> 'frequency') ILIKE 'every 2 hours' THEN jsonb_build_object('frequencyKind', 'EVERY_N_HOURS', 'intervalHours', 2)
             WHEN (elem ->> 'frequency') ~* '^every \\d+ hour' THEN
               jsonb_build_object(
                 'frequencyKind', 'EVERY_N_HOURS',
                 'intervalHours', (regexp_match(elem ->> 'frequency', 'every (\\d+) hour', 'i'))[1]::int
               )
             WHEN (elem ->> 'frequency') ~* '^\\d+ times'      THEN
               jsonb_build_object(
                 'frequencyKind', 'N_TIMES_PER_DAY',
                 'timesPerDay', (regexp_match(elem ->> 'frequency', '^(\\d+) times', 'i'))[1]::int
               )
             ELSE jsonb_build_object('frequencyKind', 'ONCE_PER_SHIFT')
           END)
          ||
          (CASE WHEN (elem ? 'commentRequired')
                THEN '{}'::jsonb
                ELSE jsonb_build_object('commentRequired', false)
           END)
        )
        FROM jsonb_array_elements(care_plan_labels) AS elem
      )
      WHERE care_plan_labels IS NOT NULL
        AND jsonb_array_length(care_plan_labels) > 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE patients
      SET care_plan_labels = (
        SELECT jsonb_agg(
          elem - 'id' - 'frequencyKind' - 'intervalHours' - 'timesPerDay' - 'commentRequired'
        )
        FROM jsonb_array_elements(care_plan_labels) AS elem
      )
      WHERE care_plan_labels IS NOT NULL
        AND jsonb_array_length(care_plan_labels) > 0
    `);
  }
}
