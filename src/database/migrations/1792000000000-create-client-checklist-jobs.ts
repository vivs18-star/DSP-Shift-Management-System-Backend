import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateClientChecklistJobs1792000000000 implements MigrationInterface {
  name = 'CreateClientChecklistJobs1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "client_checklist_jobs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "client_id" uuid NOT NULL,
        "file_id" uuid NOT NULL,
        "filename" varchar(255) NOT NULL,
        "requested_by" uuid NOT NULL,
        "notify_user_ids" uuid[] NOT NULL DEFAULT '{}',
        "status" varchar(16) NOT NULL DEFAULT 'queued',
        "deliver_in_background" boolean NOT NULL DEFAULT false,
        "processed_pages" int NOT NULL DEFAULT 0,
        "total_pages" int NOT NULL DEFAULT 0,
        "result" jsonb NULL,
        "error_message" text NULL,
        "attempts" int NOT NULL DEFAULT 0,
        "heartbeat_at" TIMESTAMP NULL,
        "started_at" TIMESTAMP NULL,
        "completed_at" TIMESTAMP NULL,
        "reviewed_at" TIMESTAMP NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_client_checklist_jobs_active_source"
      ON "client_checklist_jobs" ("org_id", "client_id", "file_id")
      WHERE "status" IN ('queued', 'extracting', 'generating')
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_client_checklist_jobs_org_source"
      ON "client_checklist_jobs" ("org_id", "client_id", "file_id", "created_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_client_checklist_jobs_status"
      ON "client_checklist_jobs" ("status", "heartbeat_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_checklist_jobs_status"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_checklist_jobs_org_source"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_client_checklist_jobs_active_source"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "client_checklist_jobs"`);
  }
}
