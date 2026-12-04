import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateClientChecklistChangeLogs1792600000000
  implements MigrationInterface
{
  name = 'CreateClientChecklistChangeLogs1792600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "client_checklist_change_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "org_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "user_id" uuid,
        "reason" text NOT NULL,
        "changes" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_client_checklist_change_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_client_checklist_change_logs_patient"
          FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_client_checklist_change_logs_org"
          FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_client_checklist_change_logs_user"
          FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_client_checklist_change_logs_patient_created"
      ON "client_checklist_change_logs" ("patient_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_client_checklist_change_logs_org"
      ON "client_checklist_change_logs" ("org_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_checklist_change_logs_org"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_client_checklist_change_logs_patient_created"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "client_checklist_change_logs"`,
    );
  }
}
