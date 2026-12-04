import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAiAuditTables1792600000000 implements MigrationInterface {
  name = 'CreateAiAuditTables1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ai_audit_runs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
        "period_type" varchar(16) NOT NULL,
        "period_start" TIMESTAMP NOT NULL,
        "period_end" TIMESTAMP NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'RUNNING',
        "trigger" varchar(16) NOT NULL DEFAULT 'SCHEDULED',
        "triggered_by_user_id" uuid NULL,
        "attempts" int NOT NULL DEFAULT 1,
        "started_at" TIMESTAMP NULL,
        "completed_at" TIMESTAMP NULL,
        "error_message" text NULL,
        "summary" jsonb NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ai_audit_runs_org_period"
      ON "ai_audit_runs" ("org_id", "period_type", "period_start")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_ai_audit_runs_org_created"
      ON "ai_audit_runs" ("org_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ai_audit_results" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "run_id" uuid NOT NULL REFERENCES "ai_audit_runs"("id") ON DELETE CASCADE,
        "org_id" uuid NOT NULL,
        "category" varchar(32) NOT NULL,
        "total_decisions" int NOT NULL DEFAULT 0,
        "reviewed" int NOT NULL DEFAULT 0,
        "pending" int NOT NULL DEFAULT 0,
        "true_positives" int NOT NULL DEFAULT 0,
        "false_positives" int NOT NULL DEFAULT 0,
        "true_negatives" int NOT NULL DEFAULT 0,
        "false_negatives" int NOT NULL DEFAULT 0,
        "edited" int NOT NULL DEFAULT 0,
        "errors" int NOT NULL DEFAULT 0,
        "accuracy" double precision NULL,
        "precision" double precision NULL,
        "recall" double precision NULL,
        "f1_score" double precision NULL,
        "false_positive_rate" double precision NULL,
        "false_negative_rate" double precision NULL,
        "false_discovery_rate" double precision NULL,
        "edit_rate" double precision NULL,
        "review_coverage" double precision NULL,
        "error_rate" double precision NULL,
        "previous_accuracy" double precision NULL,
        "accuracy_delta" double precision NULL,
        "findings" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_ai_audit_results_run_category"
      ON "ai_audit_results" ("run_id", "category")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_ai_audit_results_org_category"
      ON "ai_audit_results" ("org_id", "category")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_ai_audit_results_org_category"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_ai_audit_results_run_category"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_audit_results"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_ai_audit_runs_org_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_ai_audit_runs_org_period"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_audit_runs"`);
  }
}
