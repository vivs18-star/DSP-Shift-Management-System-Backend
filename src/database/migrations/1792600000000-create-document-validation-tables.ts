import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDocumentValidationTables1792600000000
  implements MigrationInterface
{
  name = 'CreateDocumentValidationTables1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "document_validation_runs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "kind" character varying(16) NOT NULL,
        "status" character varying(16) NOT NULL,
        "triggered_by" uuid,
        "window_start" TIMESTAMP,
        "files_checked" integer NOT NULL DEFAULT 0,
        "flagged_count" integer NOT NULL DEFAULT 0,
        "agreement_count" integer NOT NULL DEFAULT 0,
        "error_count" integer NOT NULL DEFAULT 0,
        "error_message" text,
        "started_at" TIMESTAMP NOT NULL,
        "completed_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_document_validation_runs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_document_validation_runs_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_document_validation_runs_org_created"
      ON "document_validation_runs" ("org_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "document_validation_findings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "run_id" uuid NOT NULL,
        "file_id" uuid NOT NULL,
        "category" character varying(120) NOT NULL,
        "original_filename" character varying(512) NOT NULL,
        "mime_type" character varying(255),
        "file_tags" text[] NOT NULL DEFAULT '{}',
        "bot_verdict" character varying(16) NOT NULL,
        "bot_confidence" real NOT NULL,
        "bot_reason" text NOT NULL,
        "suggested_category" character varying(120),
        "ai_verdict" character varying(16),
        "ai_reason" text,
        "ai_error" text,
        "ai_run_id" uuid,
        "ai_checked_at" TIMESTAMP,
        "review_status" character varying(24) NOT NULL,
        "flagged_by" character varying(8),
        "reviewed_by" uuid,
        "reviewed_at" TIMESTAMP,
        "review_notes" text,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_document_validation_findings" PRIMARY KEY ("id"),
        CONSTRAINT "FK_document_validation_findings_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_document_validation_findings_run"
          FOREIGN KEY ("run_id") REFERENCES "document_validation_runs"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_document_validation_findings_file"
          FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_document_validation_findings_org_status"
      ON "document_validation_findings" ("org_id", "review_status")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_document_validation_findings_file"
      ON "document_validation_findings" ("file_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_document_validation_findings_file"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_document_validation_findings_org_status"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "document_validation_findings"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_document_validation_runs_org_created"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "document_validation_runs"`);
  }
}
