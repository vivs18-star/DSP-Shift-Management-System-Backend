import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateShiftCarePlanItems1781400300000 implements MigrationInterface {
  name = 'CreateShiftCarePlanItems1781400300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE shift_care_plan_items (
        id uuid PRIMARY KEY,
        snapshot_id uuid NOT NULL REFERENCES shift_care_plan_snapshots(id) ON DELETE CASCADE,
        visit_id uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        client_id uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
        source_label_key uuid NOT NULL,
        label text NOT NULL,
        frequency_kind varchar(32) NOT NULL,
        interval_hours int,
        times_per_day int,
        comment_required boolean NOT NULL DEFAULT false,
        status varchar(16) NOT NULL DEFAULT 'PENDING',
        completed_at timestamp,
        completed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        comment text,
        ai_flags jsonb,
        client_updated_at timestamp NOT NULL DEFAULT now(),
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        deleted_at timestamp,
        CONSTRAINT shift_care_plan_items_freq_companion_chk CHECK (
          (frequency_kind <> 'EVERY_N_HOURS' OR interval_hours IS NOT NULL)
          AND
          (frequency_kind <> 'N_TIMES_PER_DAY' OR times_per_day IS NOT NULL)
        ),
        CONSTRAINT shift_care_plan_items_completion_chk CHECK (
          status = 'PENDING'
          OR (completed_at IS NOT NULL AND completed_by_user_id IS NOT NULL)
        ),
        CONSTRAINT shift_care_plan_items_skip_comment_chk CHECK (
          status <> 'SKIPPED' OR (comment IS NOT NULL AND length(trim(comment)) > 0)
        ),
        CONSTRAINT shift_care_plan_items_required_comment_chk CHECK (
          NOT (status = 'COMPLETED' AND comment_required = true)
          OR (comment IS NOT NULL AND length(trim(comment)) > 0)
        )
      )
    `);
    await queryRunner.query(`
      CREATE INDEX shift_care_plan_items_client_label_completed_idx
        ON shift_care_plan_items (client_id, source_label_key, completed_at DESC)
        WHERE deleted_at IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX shift_care_plan_items_visit_idx
        ON shift_care_plan_items (visit_id)
        WHERE deleted_at IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX shift_care_plan_items_snapshot_idx
        ON shift_care_plan_items (snapshot_id)
        WHERE deleted_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS shift_care_plan_items CASCADE`,
    );
  }
}
