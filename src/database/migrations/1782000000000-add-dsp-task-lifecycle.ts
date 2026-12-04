import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDspTaskLifecycle1782000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Extend action_items table with task lifecycle columns ──────────
    await queryRunner.query(`
      ALTER TABLE action_items
        ADD COLUMN IF NOT EXISTS task_type VARCHAR(30),
        ADD COLUMN IF NOT EXISTS requires_verification BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS verifier_id UUID,
        ADD COLUMN IF NOT EXISTS completed_by UUID,
        ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS verified_by UUID,
        ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
        ADD COLUMN IF NOT EXISTS workflow_id UUID,
        ADD COLUMN IF NOT EXISTS shift_id UUID
    `);

    // ── Foreign key constraints ───────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE action_items
        ADD CONSTRAINT fk_action_items_verifier
          FOREIGN KEY (verifier_id) REFERENCES users(id) ON DELETE SET NULL,
        ADD CONSTRAINT fk_action_items_completed_by
          FOREIGN KEY (completed_by) REFERENCES users(id) ON DELETE SET NULL,
        ADD CONSTRAINT fk_action_items_verified_by
          FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
        ADD CONSTRAINT fk_action_items_workflow
          FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE SET NULL,
        ADD CONSTRAINT fk_action_items_shift
          FOREIGN KEY (shift_id) REFERENCES visits(id) ON DELETE SET NULL
    `);

    // ── Indexes for common query patterns ─────────────────────────────
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_task_type
        ON action_items(task_type) WHERE task_type IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_requires_verification
        ON action_items(requires_verification) WHERE requires_verification = true
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_verifier_id
        ON action_items(verifier_id) WHERE verifier_id IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_status_verification
        ON action_items(status, requires_verification)
        WHERE requires_verification = true
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_workflow_id
        ON action_items(workflow_id) WHERE workflow_id IS NOT NULL
    `);

    // ── Audit trail: task status history ──────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS action_item_status_history (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        action_item_id UUID NOT NULL REFERENCES action_items(id) ON DELETE CASCADE,
        from_status VARCHAR(30),
        to_status VARCHAR(30) NOT NULL,
        changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
        reason TEXT,
        metadata JSONB,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_aish_action_item_id
        ON action_item_status_history(action_item_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS action_item_status_history`);

    await queryRunner.query(`DROP INDEX IF EXISTS idx_ai_workflow_id`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_ai_status_verification`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_ai_verifier_id`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS idx_ai_requires_verification`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS idx_ai_task_type`);

    await queryRunner.query(`
      ALTER TABLE action_items
        DROP CONSTRAINT IF EXISTS fk_action_items_shift,
        DROP CONSTRAINT IF EXISTS fk_action_items_workflow,
        DROP CONSTRAINT IF EXISTS fk_action_items_verified_by,
        DROP CONSTRAINT IF EXISTS fk_action_items_completed_by,
        DROP CONSTRAINT IF EXISTS fk_action_items_verifier
    `);

    await queryRunner.query(`
      ALTER TABLE action_items
        DROP COLUMN IF EXISTS shift_id,
        DROP COLUMN IF EXISTS workflow_id,
        DROP COLUMN IF EXISTS rejection_reason,
        DROP COLUMN IF EXISTS verified_at,
        DROP COLUMN IF EXISTS verified_by,
        DROP COLUMN IF EXISTS completed_at,
        DROP COLUMN IF EXISTS completed_by,
        DROP COLUMN IF EXISTS verifier_id,
        DROP COLUMN IF EXISTS requires_verification,
        DROP COLUMN IF EXISTS task_type
    `);
  }
}
