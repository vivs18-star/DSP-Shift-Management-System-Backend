import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWorkflowRecurringReminders1780000000017 implements MigrationInterface {
  name = 'AddWorkflowRecurringReminders1780000000017';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "workflow_scheduled_jobs"
      ADD COLUMN IF NOT EXISTS "repeat_until_resolved" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "repeat_interval_minutes" integer,
      ADD COLUMN IF NOT EXISTS "max_attempts" integer,
      ADD COLUMN IF NOT EXISTS "quiet_hours_start" character varying(5),
      ADD COLUMN IF NOT EXISTS "quiet_hours_end" character varying(5),
      ADD COLUMN IF NOT EXISTS "repeat_key" character varying(200)
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_workflow_scheduled_jobs_repeat_key_pending" ON "workflow_scheduled_jobs" ("repeat_key", "status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_workflow_scheduled_jobs_repeat_key_pending"`,
    );
    await queryRunner.query(`
      ALTER TABLE "workflow_scheduled_jobs"
      DROP COLUMN IF EXISTS "repeat_key",
      DROP COLUMN IF EXISTS "quiet_hours_end",
      DROP COLUMN IF EXISTS "quiet_hours_start",
      DROP COLUMN IF EXISTS "max_attempts",
      DROP COLUMN IF EXISTS "repeat_interval_minutes",
      DROP COLUMN IF EXISTS "repeat_until_resolved"
    `);
  }
}
