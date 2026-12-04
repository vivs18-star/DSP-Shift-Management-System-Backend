import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeparateActionItemAlertTaskConstraints1784500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 1. Add task identity columns ────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE action_items
        ADD COLUMN IF NOT EXISTS task_key    VARCHAR,
        ADD COLUMN IF NOT EXISTS task_source VARCHAR(30)
    `);

    // ── 2. Backfill task_key for existing AI suggestion review tasks ─
    await queryRunner.query(`
      UPDATE action_items
         SET task_key    = 'AI_SUGGESTION_REVIEW:' || (context->>'suggestionId'),
             task_source = 'AI_ASSIST'
       WHERE type = 'TASK'
         AND context->>'actionType' = 'AI_SUGGESTION_REVIEW'
         AND context->>'suggestionId' IS NOT NULL
         AND task_key IS NULL
    `);

    // ── 3. Backfill task_key for existing workflow tasks with dedupKey ─
    await queryRunner.query(`
      UPDATE action_items
         SET task_key    = 'WORKFLOW:' || (context->>'dedupKey'),
             task_source = 'WORKFLOW'
       WHERE type = 'TASK'
         AND alert_type = 'WORKFLOW_GENERATED'
         AND context->>'dedupKey' IS NOT NULL
         AND task_key IS NULL
    `);

    // ── 4. Stamp remaining workflow tasks without dedupKey ──────────
    await queryRunner.query(`
      UPDATE action_items
         SET task_source = 'WORKFLOW'
       WHERE type = 'TASK'
         AND alert_type = 'WORKFLOW_GENERATED'
         AND task_source IS NULL
    `);

    // ── 5. Deduplicate alert rows before creating partial unique index.
    //    Keep the newest row per (org_id, visit_id, alert_type) group
    //    and delete older duplicates. Only applies to ALERT rows. ─────
    await queryRunner.query(`
      DELETE FROM action_items a
      USING (
        SELECT org_id, visit_id, alert_type,
               MAX(created_at) AS keep_at
          FROM action_items
         WHERE type = 'ALERT'
           AND visit_id IS NOT NULL
           AND alert_type IS NOT NULL
         GROUP BY org_id, visit_id, alert_type
        HAVING COUNT(*) > 1
      ) dups
      WHERE a.type = 'ALERT'
        AND a.org_id     = dups.org_id
        AND a.visit_id   = dups.visit_id
        AND a.alert_type = dups.alert_type
        AND a.created_at < dups.keep_at
    `);

    // ── 6. Drop the old shared constraint ───────────────────────────
    await queryRunner.query(`
      ALTER TABLE action_items
        DROP CONSTRAINT IF EXISTS uq_action_item_visit_alert
    `);

    // ── 7. Create partial unique index for alerts (one per visit per type)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_action_items_alert_visit_type
        ON action_items (org_id, visit_id, alert_type)
        WHERE type = 'ALERT' AND visit_id IS NOT NULL AND alert_type IS NOT NULL
    `);

    // ── 8. Create partial unique index for tasks (one per task_key)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_action_items_task_key
        ON action_items (org_id, task_key)
        WHERE type = 'TASK' AND task_key IS NOT NULL
    `);

    // ── 9. Lookup index for task_source ─────────────────────────────
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_action_items_task_source
        ON action_items (task_source)
        WHERE task_source IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_action_items_task_source`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS uq_action_items_task_key`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS uq_action_items_alert_visit_type`,
    );

    // Restore the original shared constraint (best-effort; may fail if
    // duplicates exist for tasks).
    await queryRunner.query(`
      ALTER TABLE action_items
        ADD CONSTRAINT uq_action_item_visit_alert
          UNIQUE (org_id, visit_id, alert_type)
    `);

    await queryRunner.query(`
      ALTER TABLE action_items
        DROP COLUMN IF EXISTS task_source,
        DROP COLUMN IF EXISTS task_key
    `);
  }
}
