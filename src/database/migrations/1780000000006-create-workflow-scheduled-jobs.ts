import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkflowScheduledJobs1780000000005 implements MigrationInterface {
  name = 'CreateWorkflowScheduledJobs1780000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_scheduled_jobs'`,
    );

    if (tableExists.length > 0) return;

    await queryRunner.query(`
      CREATE TABLE "workflow_scheduled_jobs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "workflow_id" uuid NOT NULL,
        "org_id" uuid NOT NULL,
        "schedule_step_id" uuid NOT NULL,
        "source_log_id" uuid,
        "resume_log_id" uuid,
        "schedule_timing" character varying(30) NOT NULL,
        "run_at" TIMESTAMP NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'PENDING',
        "trigger_context" jsonb,
        "attempts" integer NOT NULL DEFAULT 0,
        "locked_at" TIMESTAMP,
        "completed_at" TIMESTAMP,
        "error_message" text,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_workflow_scheduled_jobs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_workflow_scheduled_jobs_workflow" FOREIGN KEY ("workflow_id")
          REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_workflow_scheduled_jobs_schedule_step" FOREIGN KEY ("schedule_step_id")
          REFERENCES "workflow_steps"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_workflow_scheduled_jobs_source_log" FOREIGN KEY ("source_log_id")
          REFERENCES "workflow_logs"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_workflow_scheduled_jobs_resume_log" FOREIGN KEY ("resume_log_id")
          REFERENCES "workflow_logs"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_workflow_scheduled_jobs_due" ON "workflow_scheduled_jobs" ("status", "run_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_workflow_scheduled_jobs_workflow_id" ON "workflow_scheduled_jobs" ("workflow_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_workflow_scheduled_jobs_org_id" ON "workflow_scheduled_jobs" ("org_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_workflow_scheduled_jobs_source_log_id" ON "workflow_scheduled_jobs" ("source_log_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_name = 'workflow_scheduled_jobs'`,
    );

    if (tableExists.length === 0) return;

    await queryRunner.query(`DROP TABLE "workflow_scheduled_jobs"`);
  }
}
