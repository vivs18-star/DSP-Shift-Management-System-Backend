import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWorkflowLogExecutionGrouping1780000000006 implements MigrationInterface {
  name = 'AddWorkflowLogExecutionGrouping1780000000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "workflow_logs"
      ADD COLUMN IF NOT EXISTS "execution_id" uuid,
      ADD COLUMN IF NOT EXISTS "parent_log_id" uuid,
      ADD COLUMN IF NOT EXISTS "root_log_id" uuid
    `);

    await queryRunner.query(`
      UPDATE "workflow_logs"
      SET
        "execution_id" = COALESCE("execution_id", "id"),
        "root_log_id" = COALESCE("root_log_id", "id")
      WHERE "execution_id" IS NULL OR "root_log_id" IS NULL
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_workflow_logs_execution_id" ON "workflow_logs" ("execution_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_workflow_logs_root_log_id" ON "workflow_logs" ("root_log_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_workflow_logs_parent_log_id" ON "workflow_logs" ("parent_log_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_workflow_logs_parent_log_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_workflow_logs_root_log_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_workflow_logs_execution_id"`,
    );
    await queryRunner.query(`
      ALTER TABLE "workflow_logs"
      DROP COLUMN IF EXISTS "root_log_id",
      DROP COLUMN IF EXISTS "parent_log_id",
      DROP COLUMN IF EXISTS "execution_id"
    `);
  }
}
